import asyncio

from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.security import hash_refresh_token
from app.models.refresh_token import RefreshToken
from tests.api.helpers import PASSWORD, register

LOGIN = "/api/v1/auth/login"
REFRESH = "/api/v1/auth/refresh"
MOBILE = {"X-Client": "mobile"}


async def test_two_concurrent_refreshes_with_one_token_succeed_only_once(
    pg_client: AsyncClient, pg_sessionmaker: async_sessionmaker[AsyncSession]
) -> None:
    await register(pg_client, "daniel")
    login = await pg_client.post(
        LOGIN, json={"username": "daniel", "password": PASSWORD}, headers=MOBILE
    )
    assert login.status_code == 200, login.text
    token = login.json()["refresh_token"]

    async with pg_sessionmaker() as locker:
        await locker.execute(
            select(RefreshToken.id)
            .where(RefreshToken.token_hash == hash_refresh_token(token))
            .with_for_update()
        )
        requests = [
            asyncio.create_task(
                pg_client.post(REFRESH, headers=MOBILE, json={"refresh_token": token})
            )
            for _ in range(2)
        ]
        await asyncio.sleep(1.0)
        await locker.rollback()
        responses = await asyncio.gather(*requests)

    assert sorted(response.status_code for response in responses) == [200, 401]
    async with pg_sessionmaker() as session:
        rows = (await session.scalars(select(RefreshToken))).all()
    assert len(rows) == 2
    assert all(row.revoked_at is not None for row in rows)
