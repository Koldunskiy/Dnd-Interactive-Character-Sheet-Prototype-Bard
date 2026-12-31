from collections.abc import AsyncIterator

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401
from app.core.config import get_settings
from app.core.rate_limit import reset_rate_limits
from app.db.base import Base
from app.db.session import get_session
from app.main import create_app
from tests.api.helpers import TEST_JWT_SECRET


@pytest.fixture(autouse=True)
def _relaxed_auth_limits(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AURELIA_AUTH_RATE_LIMIT_PER_MINUTE", "1000")
    monkeypatch.setenv("AURELIA_AUTH_RATE_LIMIT_PER_IP_PER_MINUTE", "1000")
    monkeypatch.setenv("AURELIA_JWT_SECRET", TEST_JWT_SECRET)
    get_settings.cache_clear()
    reset_rate_limits()


@pytest.fixture
async def db_sessionmaker() -> AsyncIterator[async_sessionmaker[AsyncSession]]:
    engine = create_async_engine(
        "sqlite+aiosqlite:///:memory:",
        poolclass=StaticPool,
        connect_args={"check_same_thread": False},
    )
    async with engine.begin() as connection:
        await connection.run_sync(Base.metadata.create_all)
    yield async_sessionmaker(engine, expire_on_commit=False)
    await engine.dispose()


@pytest.fixture
async def db_client(
    db_sessionmaker: async_sessionmaker[AsyncSession],
) -> AsyncIterator[AsyncClient]:
    async def override_session() -> AsyncIterator[AsyncSession]:
        async with db_sessionmaker() as session:
            yield session

    application = create_app()
    application.dependency_overrides[get_session] = override_session
    transport = ASGITransport(app=application)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        yield client
