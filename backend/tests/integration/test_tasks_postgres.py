import asyncio
import os
import uuid
from datetime import timedelta
from types import SimpleNamespace

import pytest
from httpx import AsyncClient
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.clock import utcnow
from app.core.config import get_settings
from app.models.idempotency import IdempotencyKey
from app.models.job_failure import JobFailure
from app.tasks.dead_letter import record_failure
from app.tasks.maintenance import purge_expired_task
from tests.api.helpers import PASSWORD

REGISTER = "/api/v1/auth/register"


@pytest.fixture
def task_database(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AURELIA_DATABASE_URL", os.environ["AURELIA_TEST_PG_URL"])
    get_settings.cache_clear()


async def test_the_purge_task_runs_on_postgres_in_its_own_event_loop(
    pg_client: AsyncClient,
    pg_sessionmaker: async_sessionmaker[AsyncSession],
    task_database: None,
) -> None:
    registered = await pg_client.post(REGISTER, json={"username": "daniel", "password": PASSWORD})
    assert registered.status_code == 201, registered.text
    owner_id = uuid.UUID(registered.json()["id"])
    async with pg_sessionmaker() as session:
        session.add_all(
            [
                IdempotencyKey(
                    user_id=owner_id,
                    key="old",
                    request_hash="a" * 64,
                    status="done",
                    created_at=utcnow() - timedelta(hours=48),
                ),
                IdempotencyKey(
                    user_id=owner_id,
                    key="fresh",
                    request_hash="b" * 64,
                    status="done",
                    created_at=utcnow(),
                ),
            ]
        )
        await session.commit()

    result = await asyncio.to_thread(purge_expired_task)

    assert result == {"applied_ops": 0, "idempotency_keys": 1}
    async with pg_sessionmaker() as session:
        assert list(await session.scalars(select(IdempotencyKey.key))) == ["fresh"]


async def test_a_dead_letter_row_is_stored_as_jsonb_on_postgres(
    pg_sessionmaker: async_sessionmaker[AsyncSession], task_database: None
) -> None:
    sender = SimpleNamespace(name="app.tasks.demo", request=SimpleNamespace(retries=2))

    await asyncio.to_thread(
        record_failure,
        sender=sender,
        task_id="t-1",
        exception=ValueError("bad"),
        args=("x", 1),
        kwargs={"nested": {"a": [1, 2]}},
    )

    async with pg_sessionmaker() as session:
        row = (await session.scalars(select(JobFailure))).one()
        column = (
            await session.execute(
                text(
                    "SELECT data_type FROM information_schema.columns "
                    "WHERE table_name = 'job_failures' AND column_name = 'payload'"
                )
            )
        ).scalar_one()
    assert row.task_name == "app.tasks.demo"
    assert row.attempts == 3
    assert row.error == "ValueError: bad"
    assert row.payload == {"task_id": "t-1", "args": ["x", 1], "kwargs": {"nested": {"a": [1, 2]}}}
    assert column == "jsonb"
