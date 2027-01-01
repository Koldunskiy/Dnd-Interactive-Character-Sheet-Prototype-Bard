import json
import time
from typing import Any

import pytest

NOW = 1_000.0
STAMP_KEY = "aurelia_published_at"


def _message(stamp: Any = NOW - 12.5, *, stamped: bool = True) -> bytes:
    headers: dict[str, Any] = {"task": "t", "id": "1"}
    if stamped:
        headers[STAMP_KEY] = stamp
    return json.dumps({"body": "e30=", "headers": headers, "properties": {}}).encode()


class FakeQueue:
    def __init__(self, messages: list[bytes], *, vanished: bool = False) -> None:
        self.messages = messages
        self.vanished = vanished
        self.calls: list[tuple[Any, ...]] = []

    async def llen(self, name: str) -> int:
        self.calls.append(("llen", name))
        return len(self.messages)

    async def lindex(self, name: str, index: int) -> bytes | None:
        self.calls.append(("lindex", name, index))
        if self.vanished or not self.messages:
            return None
        return self.messages[index]


def test_the_age_of_a_message_is_now_minus_the_publish_time() -> None:
    from app.services.operational_metrics import queue_age_seconds

    assert queue_age_seconds(_message(), NOW) == 12.5
    assert queue_age_seconds(_message().decode(), NOW) == 12.5


@pytest.mark.parametrize(
    "raw",
    [
        _message(stamped=False),
        b"not json",
        b"[1, 2]",
        json.dumps({"headers": "x"}),
        json.dumps({"headers": {STAMP_KEY: "soon"}}),
        json.dumps({"headers": {STAMP_KEY: True}}),
    ],
)
def test_a_message_without_a_usable_publish_time_has_an_unknown_age(raw: str | bytes) -> None:
    from app.services.operational_metrics import queue_age_seconds

    assert queue_age_seconds(raw, NOW) is None


def test_a_publish_time_in_the_future_gives_an_age_of_zero() -> None:
    from app.services.operational_metrics import queue_age_seconds

    assert queue_age_seconds(_message(NOW + 30), NOW) == 0.0


async def test_an_empty_queue_has_depth_zero_and_age_zero() -> None:
    from app.services.operational_metrics import read_queue

    queue = FakeQueue([])
    assert await read_queue(queue, NOW) == (0, 0.0)
    assert queue.calls == [("llen", "celery")]


async def test_the_age_is_taken_from_the_oldest_message_at_the_tail_of_the_list() -> None:
    from app.services.operational_metrics import read_queue

    newest, middle, oldest = _message(NOW - 1), _message(NOW - 10), _message(NOW - 30)
    queue = FakeQueue([newest, middle, oldest])
    assert await read_queue(queue, NOW) == (3, 30.0)
    assert queue.calls == [("llen", "celery"), ("lindex", "celery", -1)]


async def test_an_unstamped_oldest_message_gives_an_unknown_age() -> None:
    from app.services.operational_metrics import read_queue

    assert await read_queue(FakeQueue([_message(stamped=False)]), NOW) == (1, None)


async def test_a_message_consumed_between_the_two_reads_gives_an_age_of_zero() -> None:
    from app.services.operational_metrics import read_queue

    assert await read_queue(FakeQueue([_message(), _message()], vanished=True), NOW) == (2, 0.0)


def test_publishing_stamps_the_time_into_the_message_headers() -> None:
    from app.core.metrics import PUBLISHED_AT_HEADER
    from app.tasks.celery_app import stamp_publish_time

    headers: dict[str, Any] = {"task": "t"}
    before = time.time()
    stamp_publish_time(headers=headers, body=None, exchange="", routing_key="celery")
    after = time.time()
    assert PUBLISHED_AT_HEADER == STAMP_KEY
    assert before <= headers[STAMP_KEY] <= after
    assert headers["task"] == "t"


def test_publishing_without_headers_does_not_fail() -> None:
    from app.tasks.celery_app import stamp_publish_time

    stamp_publish_time(headers=None)


def test_the_queue_name_is_the_celery_default_queue() -> None:
    from app.core.metrics import QUEUE_NAME
    from app.tasks.celery_app import celery_app

    assert celery_app.conf.task_default_queue == QUEUE_NAME


def test_the_operational_gauges_are_rendered() -> None:
    from app.core.metrics import OperationalSnapshot, render_metrics

    text = render_metrics(OperationalSnapshot(3, 12.5, 4)).decode()
    assert 'aurelia_queue_depth{queue="celery"} 3.0' in text
    assert 'aurelia_queue_oldest_message_age_seconds{queue="celery"} 12.5' in text
    assert "aurelia_dead_letter_jobs 4.0" in text
    assert 'aurelia_metrics_source_up{source="redis"} 1.0' in text
    assert 'aurelia_metrics_source_up{source="database"} 1.0' in text


def test_unavailable_sources_are_reported_and_their_gauges_are_left_out() -> None:
    from app.core.metrics import OperationalSnapshot, render_metrics

    text = render_metrics(OperationalSnapshot()).decode()
    assert 'aurelia_metrics_source_up{source="redis"} 0.0' in text
    assert 'aurelia_metrics_source_up{source="database"} 0.0' in text
    for name in (
        "aurelia_queue_depth",
        "aurelia_queue_oldest_message_age_seconds",
        "aurelia_dead_letter_jobs",
    ):
        assert name not in text


def test_rendering_without_a_snapshot_has_no_operational_gauges() -> None:
    from app.core.metrics import render_metrics

    assert "aurelia_metrics_source_up" not in render_metrics().decode()
