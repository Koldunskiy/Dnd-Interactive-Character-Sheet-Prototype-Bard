import logging
import uuid
from collections.abc import Callable, Iterator
from datetime import timedelta
from pathlib import Path
from typing import Any

import pytest
from redis import exceptions as redis_exceptions
from sqlalchemy import create_engine, func, select
from sqlalchemy import exc as sa_exc
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session

import app.models  # noqa: F401
import app.tasks.dead_letter  # noqa: F401
from app.core.clock import utcnow
from app.core.config import get_settings
from app.db.base import Base
from app.models.applied_op import AppliedOp
from app.models.idempotency import IdempotencyKey
from app.models.job_failure import JobFailure
from app.tasks import maintenance
from app.tasks.celery_app import PURGE_TASK_NAME
from app.tasks.maintenance import MAX_RETRIES, purge_expired_task
from app.tasks.retry import TRANSIENT_ERRORS

EMPTY = {"applied_ops": 0, "idempotency_keys": 0}


@pytest.fixture
def failure_db(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[Engine]:
    path = tmp_path / "resilience.db"
    engine = create_engine(f"sqlite:///{path.as_posix()}")
    Base.metadata.create_all(engine)
    monkeypatch.setenv("AURELIA_DATABASE_URL", f"sqlite+aiosqlite:///{path.as_posix()}")
    get_settings.cache_clear()
    yield engine
    engine.dispose()
    get_settings.cache_clear()


def _fail_times(
    monkeypatch: pytest.MonkeyPatch,
    failures: int,
    error: Callable[[], Exception] = lambda: ConnectionError("boom"),
) -> list[int]:
    calls: list[int] = []

    def flaky(work: Any) -> dict[str, int]:
        calls.append(1)
        if len(calls) <= failures:
            raise error()
        return dict(EMPTY)

    monkeypatch.setattr(maintenance, "run_in_session", flaky)
    return calls


def _failures(engine: Engine) -> list[JobFailure]:
    with Session(engine) as session:
        return list(session.scalars(select(JobFailure)))


def test_the_purge_task_retries_and_then_succeeds(
    failure_db: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls = _fail_times(monkeypatch, 2)
    result = purge_expired_task.apply()
    assert result.successful()
    assert result.get() == EMPTY
    assert len(calls) == 3
    assert _failures(failure_db) == []


def test_the_purge_task_succeeds_on_the_last_allowed_attempt(
    failure_db: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls = _fail_times(monkeypatch, MAX_RETRIES)
    result = purge_expired_task.apply()
    assert result.successful()
    assert len(calls) == MAX_RETRIES + 1
    assert _failures(failure_db) == []


def test_the_purge_task_that_keeps_failing_is_dead_lettered_once(
    failure_db: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls = _fail_times(monkeypatch, 100)
    result = purge_expired_task.apply()
    assert result.failed()
    assert len(calls) == MAX_RETRIES + 1
    rows = _failures(failure_db)
    assert len(rows) == 1
    row = rows[0]
    assert row.task_name == PURGE_TASK_NAME
    assert row.attempts == MAX_RETRIES + 1
    assert row.error == "ConnectionError: boom"
    assert row.payload["args"] == []
    assert row.payload["kwargs"] == {}
    assert isinstance(row.payload["task_id"], str)


def test_a_failing_dead_letter_store_does_not_change_the_task_outcome(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    _fail_times(monkeypatch, 100)
    missing = tmp_path / "missing" / "resilience.db"
    monkeypatch.setenv("AURELIA_DATABASE_URL", f"sqlite+aiosqlite:///{missing.as_posix()}")
    get_settings.cache_clear()
    with caplog.at_level(logging.ERROR):
        result = purge_expired_task.apply()
    assert result.failed()
    assert "dead-letter record failed" in caplog.text
    get_settings.cache_clear()


def test_a_failure_between_the_two_deletes_leaves_both_tables_untouched(
    failure_db: Engine,
) -> None:
    old = utcnow() - timedelta(hours=48)
    with Session(failure_db) as session:
        session.add(
            AppliedOp(op_id=uuid.uuid4(), character_id=uuid.uuid4(), version=2, created_at=old)
        )
        session.commit()
    IdempotencyKey.__table__.drop(failure_db)
    result = purge_expired_task.apply()
    assert result.failed()
    with Session(failure_db) as session:
        assert session.scalar(select(func.count()).select_from(AppliedOp)) == 1
        row = session.scalars(select(JobFailure)).one()
    assert row.attempts == MAX_RETRIES + 1
    assert row.error.startswith("OperationalError:")


def test_a_programming_error_is_dead_lettered_without_retries(
    failure_db: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls = _fail_times(monkeypatch, 100, lambda: RuntimeError("boom"))
    result = purge_expired_task.apply()
    assert result.failed()
    assert len(calls) == 1
    rows = _failures(failure_db)
    assert len(rows) == 1
    assert rows[0].attempts == 1
    assert rows[0].error == "RuntimeError: boom"


TRANSIENT_FACTORIES = [
    pytest.param(lambda: ConnectionError("boom"), id="connection"),
    pytest.param(lambda: TimeoutError("boom"), id="timeout"),
    pytest.param(lambda: redis_exceptions.ConnectionError("boom"), id="redis-connection"),
    pytest.param(lambda: redis_exceptions.TimeoutError("boom"), id="redis-timeout"),
    pytest.param(lambda: sa_exc.OperationalError("SELECT 1", {}, Exception("boom")), id="database"),
]


@pytest.mark.parametrize("error", TRANSIENT_FACTORIES)
def test_every_transient_error_is_retried_until_the_limit(
    failure_db: Engine, monkeypatch: pytest.MonkeyPatch, error: Callable[[], Exception]
) -> None:
    calls = _fail_times(monkeypatch, 100, error)
    result = purge_expired_task.apply()
    assert result.failed()
    assert len(calls) == MAX_RETRIES + 1
    rows = _failures(failure_db)
    assert len(rows) == 1
    assert rows[0].attempts == MAX_RETRIES + 1


def test_the_transient_list_matches_the_policy() -> None:
    assert issubclass(ConnectionError, TRANSIENT_ERRORS)
    assert issubclass(TimeoutError, TRANSIENT_ERRORS)
    assert issubclass(sa_exc.OperationalError, TRANSIENT_ERRORS)
    assert issubclass(redis_exceptions.ConnectionError, TRANSIENT_ERRORS)
    assert issubclass(redis_exceptions.TimeoutError, TRANSIENT_ERRORS)
    for permanent in (RuntimeError, ValueError, KeyError, AttributeError, TypeError):
        assert not issubclass(permanent, TRANSIENT_ERRORS)
    assert purge_expired_task.max_retries == get_settings().task_max_retries
