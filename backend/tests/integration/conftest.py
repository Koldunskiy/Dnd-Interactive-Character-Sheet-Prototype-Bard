import os
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from alembic.config import Config
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.engine import Connection, make_url
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from alembic import command
from app.core.config import get_settings
from app.core.rate_limit import reset_rate_limits
from app.db.session import get_session
from app.main import create_app
from tests.api.helpers import TEST_JWT_SECRET

PG_URL = os.environ.get("AURELIA_TEST_PG_URL")
BACKEND_DIR = Path(__file__).resolve().parents[2]


def pytest_collection_modifyitems(items: list[pytest.Item]) -> None:
    if PG_URL:
        return
    skip = pytest.mark.skip(reason="AURELIA_TEST_PG_URL is not set")
    for item in items:
        if "tests/integration" in str(item.fspath).replace("\\", "/"):
            item.add_marker(skip)


def _upgrade(connection: Connection) -> None:
    config = Config(str(BACKEND_DIR / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    config.attributes["connection"] = connection
    command.upgrade(config, "head")


@pytest.fixture(autouse=True)
def _relaxed_limits(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AURELIA_AUTH_RATE_LIMIT_PER_MINUTE", "1000")
    monkeypatch.setenv("AURELIA_AUTH_RATE_LIMIT_PER_IP_PER_MINUTE", "1000")
    monkeypatch.setenv("AURELIA_JWT_SECRET", TEST_JWT_SECRET)
    get_settings.cache_clear()
    reset_rate_limits()


@pytest.fixture
async def pg_sessionmaker() -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    assert PG_URL is not None
    database = make_url(PG_URL).database or ""
    assert database.endswith("_test"), "the integration database name must end with _test"
    engine = create_async_engine(PG_URL)
    async with engine.begin() as connection:
        await connection.execute(text("DROP SCHEMA public CASCADE"))
        await connection.execute(text("CREATE SCHEMA public"))
        await connection.run_sync(_upgrade)
    yield async_sessionmaker(engine, expire_on_commit=False)
    await engine.dispose()


@pytest.fixture
async def pg_client(
    pg_sessionmaker: async_sessionmaker[AsyncSession],
) -> AsyncIterator[AsyncClient]:
    async def override_session() -> AsyncIterator[AsyncSession]:
        async with pg_sessionmaker() as session:
            yield session

    application = create_app()
    application.dependency_overrides[get_session] = override_session
    async with AsyncClient(
        transport=ASGITransport(app=application), base_url="http://test"
    ) as client:
        yield client
