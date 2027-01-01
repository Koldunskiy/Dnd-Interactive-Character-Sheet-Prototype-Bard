from collections.abc import AsyncIterator

import pytest
from httpx import ASGITransport, AsyncClient
from prometheus_client.parser import text_string_to_metric_families
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.db.session import get_session
from app.main import create_app
from app.models.job_failure import JobFailure

UNREACHABLE_REDIS = "redis://127.0.0.1:1/0"

Samples = dict[tuple[str, tuple[tuple[str, str], ...]], float]


def _samples(text: str) -> Samples:
    return {
        (sample.name, tuple(sorted(sample.labels.items()))): sample.value
        for family in text_string_to_metric_families(text)
        for sample in family.samples
    }


@pytest.fixture(autouse=True)
def _unreachable_redis(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AURELIA_REDIS_URL", UNREACHABLE_REDIS)
    get_settings.cache_clear()


async def test_dead_letter_rows_are_counted_and_an_unreachable_redis_is_reported(
    db_client: AsyncClient, db_sessionmaker: async_sessionmaker[AsyncSession]
) -> None:
    async with db_sessionmaker() as session:
        session.add_all(
            JobFailure(task_name="app.tasks.demo", payload={}, error="boom", attempts=1)
            for _ in range(2)
        )
        await session.commit()
    response = await db_client.get("/metrics")
    assert response.status_code == 200
    samples = _samples(response.text)
    assert samples[("aurelia_dead_letter_jobs", ())] == 2.0
    assert samples[("aurelia_metrics_source_up", (("source", "database"),))] == 1.0
    assert samples[("aurelia_metrics_source_up", (("source", "redis"),))] == 0.0
    assert "aurelia_queue_depth" not in response.text
    assert "aurelia_queue_oldest_message_age_seconds" not in response.text


async def test_a_database_failure_is_reported_and_hides_the_dead_letter_count() -> None:
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    sessionmaker = async_sessionmaker(engine, expire_on_commit=False)

    async def empty_database() -> AsyncIterator[AsyncSession]:
        async with sessionmaker() as session:
            yield session

    application = create_app()
    application.dependency_overrides[get_session] = empty_database
    async with AsyncClient(
        transport=ASGITransport(app=application), base_url="http://test"
    ) as client:
        response = await client.get("/metrics")
    await engine.dispose()
    assert response.status_code == 200
    samples = _samples(response.text)
    assert samples[("aurelia_metrics_source_up", (("source", "database"),))] == 0.0
    assert "aurelia_dead_letter_jobs" not in response.text
