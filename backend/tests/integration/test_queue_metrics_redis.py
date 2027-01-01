import asyncio
import os
from collections.abc import Iterator
from typing import Any
from urllib.parse import urlparse

import pytest
import redis
from httpx import AsyncClient
from prometheus_client.parser import text_string_to_metric_families

from app.core.config import get_settings
from app.tasks.celery_app import PURGE_SNAPSHOTS_TASK_NAME, PURGE_TASK_NAME, celery_app

REDIS_URL = os.environ.get("AURELIA_TEST_REDIS_URL")

pytestmark = pytest.mark.skipif(REDIS_URL is None, reason="AURELIA_TEST_REDIS_URL is not set")

QUEUE = (("queue", "celery"),)


@pytest.fixture
def redis_url() -> Iterator[str]:
    assert REDIS_URL is not None
    database = urlparse(REDIS_URL).path.lstrip("/")
    assert database.isdigit() and int(database) != 0, "the integration Redis database must not be 0"
    client = redis.Redis.from_url(REDIS_URL)
    client.flushdb()
    yield REDIS_URL
    client.flushdb()
    client.close()


def _send(url: str, name: str) -> None:
    with celery_app.connection_for_write(url) as connection:
        celery_app.send_task(name, connection=connection)


async def _scrape(client: AsyncClient) -> dict[tuple[str, tuple[tuple[str, str], ...]], float]:
    response = await client.get("/metrics")
    assert response.status_code == 200, response.text
    return {
        (sample.name, tuple(sorted(sample.labels.items()))): sample.value
        for family in text_string_to_metric_families(response.text)
        for sample in family.samples
    }


async def test_queue_depth_and_age_are_read_from_live_redis(
    pg_client: AsyncClient, redis_url: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("AURELIA_REDIS_URL", redis_url)
    get_settings.cache_clear()
    _send(redis_url, PURGE_TASK_NAME)
    await asyncio.sleep(1.2)
    _send(redis_url, PURGE_SNAPSHOTS_TASK_NAME)

    samples = await _scrape(pg_client)
    assert samples[("aurelia_queue_depth", QUEUE)] == 2.0
    age = samples[("aurelia_queue_oldest_message_age_seconds", QUEUE)]
    assert 1.0 <= age < 30.0
    assert samples[("aurelia_dead_letter_jobs", ())] == 0.0
    assert samples[("aurelia_metrics_source_up", (("source", "redis"),))] == 1.0
    assert samples[("aurelia_metrics_source_up", (("source", "database"),))] == 1.0

    cleaner: Any = redis.Redis.from_url(redis_url)
    cleaner.delete("celery")
    cleaner.close()
    drained = await _scrape(pg_client)
    assert drained[("aurelia_queue_depth", QUEUE)] == 0.0
    assert drained[("aurelia_queue_oldest_message_age_seconds", QUEUE)] == 0.0
