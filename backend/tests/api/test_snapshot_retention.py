import uuid
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from httpx import AsyncClient
from sqlalchemy import create_engine, func, select
from sqlalchemy.engine import Engine
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import Session

import app.models  # noqa: F401
from app.core.clock import utcnow
from app.core.config import Settings, get_settings
from app.db.base import Base
from app.models.snapshot import CharacterSnapshot
from app.services.snapshots import purge_snapshots
from app.tasks.celery_app import PURGE_INTERVAL_SECONDS, PURGE_SNAPSHOTS_TASK_NAME, celery_app
from app.tasks.maintenance import purge_snapshots_task
from app.tasks.retry import TRANSIENT_ERRORS
from tests.api.test_sync import change, create_character, hp, new_user, note, push

NOW = datetime(2026, 12, 31, 12, 0, tzinfo=UTC)


def _at(days_ago: int, hour: int) -> datetime:
    return (NOW - timedelta(days=days_ago)).replace(hour=hour, minute=0)


def _snapshot(character_id: uuid.UUID, version: int, created_at: datetime) -> CharacterSnapshot:
    return CharacterSnapshot(
        character_id=character_id, version=version, data={}, created_at=created_at
    )


async def _versions(
    sessionmaker: async_sessionmaker[AsyncSession], character_id: uuid.UUID
) -> list[int]:
    async with sessionmaker() as session:
        rows = await session.scalars(
            select(CharacterSnapshot.version)
            .where(CharacterSnapshot.character_id == character_id)
            .order_by(CharacterSnapshot.version)
        )
        return list(rows)


async def test_the_last_n_versions_are_kept_and_a_second_run_removes_nothing(
    db_sessionmaker: async_sessionmaker[AsyncSession],
) -> None:
    character = uuid.uuid4()
    old = NOW - timedelta(days=30)
    async with db_sessionmaker() as session:
        session.add_all(_snapshot(character, version, old) for version in range(1, 31))
        await session.commit()
        assert await purge_snapshots(session, 20, 7, now=NOW) == 10
        assert await purge_snapshots(session, 20, 7, now=NOW) == 0
    assert await _versions(db_sessionmaker, character) == list(range(11, 31))


async def test_exactly_n_versions_are_all_kept(
    db_sessionmaker: async_sessionmaker[AsyncSession],
) -> None:
    character = uuid.uuid4()
    async with db_sessionmaker() as session:
        session.add_all(
            _snapshot(character, version, NOW - timedelta(days=30)) for version in range(1, 4)
        )
        await session.commit()
        assert await purge_snapshots(session, 3, 7, now=NOW) == 0
    assert await _versions(db_sessionmaker, character) == [1, 2, 3]


async def test_one_daily_point_is_kept_for_each_day_inside_the_window(
    db_sessionmaker: async_sessionmaker[AsyncSession],
) -> None:
    character = uuid.uuid4()
    stamps = {1: _at(2, 8), 2: _at(2, 20), 3: _at(1, 10), 4: _at(1, 22), 5: _at(0, 1), 6: _at(0, 2)}
    async with db_sessionmaker() as session:
        session.add_all(_snapshot(character, version, stamp) for version, stamp in stamps.items())
        await session.commit()
        assert await purge_snapshots(session, 2, 3, now=NOW) == 2
    assert await _versions(db_sessionmaker, character) == [2, 4, 5, 6]


async def test_a_snapshot_older_than_the_window_is_not_a_daily_point(
    db_sessionmaker: async_sessionmaker[AsyncSession],
) -> None:
    character = uuid.uuid4()
    stamps = {1: _at(2, 23), 2: _at(1, 13), 3: _at(0, 1)}
    async with db_sessionmaker() as session:
        session.add_all(_snapshot(character, version, stamp) for version, stamp in stamps.items())
        await session.commit()
        assert await purge_snapshots(session, 1, 1, now=NOW) == 1
    assert await _versions(db_sessionmaker, character) == [2, 3]


async def test_a_zero_window_keeps_only_the_last_n_versions(
    db_sessionmaker: async_sessionmaker[AsyncSession],
) -> None:
    character = uuid.uuid4()
    async with db_sessionmaker() as session:
        session.add_all(_snapshot(character, version, _at(0, version)) for version in range(1, 5))
        await session.commit()
        assert await purge_snapshots(session, 2, 0, now=NOW) == 2
    assert await _versions(db_sessionmaker, character) == [3, 4]


async def test_each_character_is_counted_separately(
    db_sessionmaker: async_sessionmaker[AsyncSession],
) -> None:
    first, second = uuid.uuid4(), uuid.uuid4()
    old = NOW - timedelta(days=30)
    async with db_sessionmaker() as session:
        session.add_all(_snapshot(first, version, old) for version in range(1, 6))
        session.add_all(_snapshot(second, version, old) for version in range(1, 4))
        await session.commit()
        assert await purge_snapshots(session, 3, 7, now=NOW) == 2
    assert await _versions(db_sessionmaker, first) == [3, 4, 5]
    assert await _versions(db_sessionmaker, second) == [1, 2, 3]


async def test_a_purged_base_version_is_rejected_and_a_kept_one_is_rebased(
    db_client: AsyncClient, db_sessionmaker: async_sessionmaker[AsyncSession]
) -> None:
    headers, _ = await new_user(db_client, "daniel")
    hero = await create_character(db_client, headers)
    for version, patch in ((1, hp(7)), (2, note("a")), (3, note("b"))):
        done = await push(db_client, headers, change(hero["id"], version, patch))
        assert done.json()["results"][0]["status"] == "applied"
    async with db_sessionmaker() as session:
        assert await purge_snapshots(session, 2, 0, now=NOW) == 2

    stale = await push(db_client, headers, change(hero["id"], 1, note("late")))
    rejected = stale.json()["results"][0]
    assert rejected["status"] == "rejected"
    assert rejected["error"]["code"] == "base_version_unknown"
    assert rejected["error"]["retryable"] is False

    kept = await push(db_client, headers, change(hero["id"], 3, hp(9)))
    rebased = kept.json()["results"][0]
    assert rebased["status"] == "applied"
    assert rebased["rebased"] is True


@pytest.fixture
def retention_db(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[Engine]:
    path = tmp_path / "retention.db"
    engine = create_engine(f"sqlite:///{path.as_posix()}")
    Base.metadata.create_all(engine)
    monkeypatch.setenv("AURELIA_DATABASE_URL", f"sqlite+aiosqlite:///{path.as_posix()}")
    get_settings.cache_clear()
    yield engine
    engine.dispose()
    get_settings.cache_clear()


def test_the_snapshot_task_prunes_with_the_configured_limits(retention_db: Engine) -> None:
    character = uuid.uuid4()
    old = utcnow() - timedelta(days=30)
    with Session(retention_db) as session:
        session.add_all(_snapshot(character, version, old) for version in range(1, 26))
        session.commit()
    assert purge_snapshots_task() == {"snapshots": 5}
    with Session(retention_db) as session:
        assert session.scalar(select(func.count()).select_from(CharacterSnapshot)) == 20


def test_beat_schedules_the_snapshot_purge_hourly() -> None:
    entry = celery_app.conf.beat_schedule["purge-old-snapshots"]
    assert entry["task"] == PURGE_SNAPSHOTS_TASK_NAME
    assert entry["schedule"] == PURGE_INTERVAL_SECONDS == 3600


def test_the_snapshot_task_shares_the_retry_policy_and_the_settings_defaults() -> None:
    assert purge_snapshots_task.name == PURGE_SNAPSHOTS_TASK_NAME
    assert purge_snapshots_task.acks_late is True
    assert tuple(purge_snapshots_task.autoretry_for) == TRANSIENT_ERRORS
    assert purge_snapshots_task.max_retries == get_settings().task_max_retries
    defaults = Settings(_env_file=None)
    assert defaults.task_max_retries == 3
    assert defaults.snapshot_keep_versions == 20
    assert defaults.snapshot_daily_window_days == 7
