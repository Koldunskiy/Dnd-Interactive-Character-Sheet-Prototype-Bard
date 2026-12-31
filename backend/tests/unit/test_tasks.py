import logging
import uuid
from collections.abc import Iterator
from datetime import timedelta
from pathlib import Path
from types import SimpleNamespace

import pytest
from celery.signals import task_failure
from sqlalchemy import create_engine, func, select
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session

import app.models  # noqa: F401
from app.core.clock import utcnow
from app.core.config import get_settings
from app.db.base import Base
from app.models.applied_op import AppliedOp
from app.models.idempotency import IdempotencyKey
from app.models.job_failure import JobFailure
from app.tasks.celery_app import PURGE_INTERVAL_SECONDS, PURGE_TASK_NAME, celery_app
from app.tasks.dead_letter import record_failure
from app.tasks.maintenance import MAX_RETRIES, purge_expired_task
from app.tasks.retry import TRANSIENT_ERRORS


@pytest.fixture
def task_db(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[Engine]:
    path = tmp_path / "tasks.db"
    engine = create_engine(f"sqlite:///{path.as_posix()}")
    Base.metadata.create_all(engine)
    monkeypatch.setenv("AURELIA_DATABASE_URL", f"sqlite+aiosqlite:///{path.as_posix()}")
    get_settings.cache_clear()
    yield engine
    engine.dispose()
    get_settings.cache_clear()


def _seed_expired_and_fresh(engine: Engine) -> None:
    old = utcnow() - timedelta(hours=48)
    fresh = utcnow()
    with Session(engine) as session:
        session.add_all(
            [
                IdempotencyKey(
                    user_id=uuid.uuid4(),
                    key="old",
                    request_hash="a" * 64,
                    status="done",
                    created_at=old,
                ),
                IdempotencyKey(
                    user_id=uuid.uuid4(),
                    key="fresh",
                    request_hash="b" * 64,
                    status="done",
                    created_at=fresh,
                ),
                AppliedOp(op_id=uuid.uuid4(), character_id=uuid.uuid4(), version=2, created_at=old),
                AppliedOp(
                    op_id=uuid.uuid4(), character_id=uuid.uuid4(), version=2, created_at=fresh
                ),
            ]
        )
        session.commit()


def test_celery_app_is_configured_for_reliable_delivery() -> None:
    conf = celery_app.conf
    assert conf.broker_url == get_settings().redis_url
    assert conf.task_acks_late is True
    assert conf.task_reject_on_worker_lost is True
    assert conf.worker_prefetch_multiplier == 1
    assert conf.task_serializer == "json"
    assert list(conf.accept_content) == ["json"]
    assert conf.broker_connection_retry_on_startup is True
    assert "app.tasks.maintenance" in conf.include
    assert "app.tasks.dead_letter" in conf.include


def test_beat_schedules_the_purge_task_hourly() -> None:
    entry = celery_app.conf.beat_schedule["purge-expired-sync-records"]
    assert entry["task"] == PURGE_TASK_NAME
    assert entry["schedule"] == PURGE_INTERVAL_SECONDS == 3600


def test_purge_task_is_registered_with_the_retry_policy() -> None:
    assert purge_expired_task.name == PURGE_TASK_NAME
    assert purge_expired_task.acks_late is True
    assert purge_expired_task.reject_on_worker_lost is True
    assert tuple(purge_expired_task.autoretry_for) == TRANSIENT_ERRORS
    assert purge_expired_task.retry_backoff is True
    assert purge_expired_task.retry_backoff_max == 300
    assert purge_expired_task.retry_jitter is True
    assert purge_expired_task.max_retries == MAX_RETRIES == 3


def test_purge_task_removes_only_expired_rows(task_db: Engine) -> None:
    _seed_expired_and_fresh(task_db)
    result = purge_expired_task()
    assert result == {"applied_ops": 1, "idempotency_keys": 1}
    with Session(task_db) as session:
        assert list(session.scalars(select(IdempotencyKey.key))) == ["fresh"]
        assert session.scalar(select(func.count()).select_from(AppliedOp)) == 1


def test_running_the_purge_task_twice_removes_nothing_the_second_time(task_db: Engine) -> None:
    _seed_expired_and_fresh(task_db)
    assert purge_expired_task() == {"applied_ops": 1, "idempotency_keys": 1}
    assert purge_expired_task() == {"applied_ops": 0, "idempotency_keys": 0}


class _FailedTask:
    name = PURGE_TASK_NAME
    request = SimpleNamespace(retries=3)


def test_a_failed_task_is_recorded_in_job_failures_through_the_signal(task_db: Engine) -> None:
    sender = _FailedTask()
    task_failure.send(
        sender=sender,
        task_id="abc",
        exception=RuntimeError("boom"),
        args=(1,),
        kwargs={"k": "v"},
        traceback=None,
        einfo=None,
    )
    with Session(task_db) as session:
        row = session.scalars(select(JobFailure)).one()
    assert row.task_name == PURGE_TASK_NAME
    assert row.attempts == 4
    assert row.error == "RuntimeError: boom"
    assert row.payload == {"task_id": "abc", "args": [1], "kwargs": {"k": "v"}}
    assert row.created_at is not None


def test_recording_a_failure_never_raises(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    missing = tmp_path / "missing" / "tasks.db"
    monkeypatch.setenv("AURELIA_DATABASE_URL", f"sqlite+aiosqlite:///{missing.as_posix()}")
    get_settings.cache_clear()
    sender = SimpleNamespace(name=PURGE_TASK_NAME, request=SimpleNamespace(retries=0))
    with caplog.at_level(logging.ERROR):
        record_failure(sender=sender, task_id="abc", exception=RuntimeError("boom"))
    assert "dead-letter record failed" in caplog.text
    get_settings.cache_clear()


def test_the_broker_visibility_timeout_comes_from_the_settings() -> None:
    options = celery_app.conf.broker_transport_options
    assert options["visibility_timeout"] == get_settings().task_visibility_timeout_seconds == 3600
