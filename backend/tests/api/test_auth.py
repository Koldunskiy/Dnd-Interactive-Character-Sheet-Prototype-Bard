import re
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient, Response
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import get_settings
from app.core.rate_limit import reset_rate_limits
from app.core.security import hash_refresh_token
from app.models.refresh_token import RefreshToken
from app.models.user import User
from app.services.auth import issue_tokens
from tests.api.helpers import PASSWORD, register

REGISTER = "/api/v1/auth/register"
LOGIN = "/api/v1/auth/login"
REFRESH = "/api/v1/auth/refresh"
LOGOUT = "/api/v1/auth/logout"
WEB = {"X-Client": "web"}
MOBILE = {"X-Client": "mobile"}


def _cookie_value(response: Response) -> str:
    header = response.headers["set-cookie"]
    match = re.match(r"__Host-refresh=([^;]+)", header)
    assert match, header
    return match.group(1)


async def _login(client: AsyncClient, username: str, headers: dict[str, str]) -> Response:
    return await client.post(
        LOGIN, json={"username": username, "password": PASSWORD}, headers=headers
    )


async def _post_with_refresh_cookie(
    client: AsyncClient, url: str, token: str, headers: dict[str, str]
) -> Response:
    client.cookies.clear()
    client.cookies.set("__Host-refresh", token)
    try:
        return await client.post(url, headers=headers)
    finally:
        client.cookies.clear()


async def test_register_creates_a_user_without_leaking_the_hash(
    db_client: AsyncClient,
) -> None:
    response = await db_client.post(REGISTER, json={"username": "Daniel", "password": PASSWORD})
    assert response.status_code == 201
    body = response.json()
    assert body["username"] == "daniel"
    assert uuid.UUID(body["id"])
    assert "password" not in response.text


async def test_duplicate_username_is_rejected_case_insensitively(
    db_client: AsyncClient,
) -> None:
    await register(db_client, "daniel")
    response = await db_client.post(REGISTER, json={"username": "DANIEL", "password": PASSWORD})
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "username_taken"


async def test_login_in_web_mode_sets_a_hardened_cookie_and_hides_the_refresh_token(
    db_client: AsyncClient,
) -> None:
    await register(db_client, "daniel")
    response = await _login(db_client, "daniel", WEB)
    assert response.status_code == 200
    body = response.json()
    assert body["expires_in"] == 900
    assert "refresh_token" not in body
    cookie = response.headers["set-cookie"].lower()
    assert cookie.startswith("__host-refresh=")
    for flag in ("httponly", "secure", "samesite=strict", "path=/"):
        assert flag in cookie
    assert "domain=" not in cookie


async def test_login_in_mobile_mode_returns_the_refresh_token_in_the_body(
    db_client: AsyncClient,
) -> None:
    await register(db_client, "daniel")
    response = await _login(db_client, "daniel", MOBILE)
    assert response.status_code == 200
    assert response.json()["refresh_token"]
    assert "set-cookie" not in response.headers


async def test_wrong_password_and_unknown_user_give_the_same_error(
    db_client: AsyncClient,
) -> None:
    await register(db_client, "daniel")
    wrong = await db_client.post(LOGIN, json={"username": "daniel", "password": "not-the-password"})
    unknown = await db_client.post(LOGIN, json={"username": "nobody", "password": PASSWORD})
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json()["error"]["code"] == unknown.json()["error"]["code"] == "invalid_credentials"
    assert wrong.json()["error"]["message"] == unknown.json()["error"]["message"]


async def test_invalid_client_header_is_rejected(db_client: AsyncClient) -> None:
    await register(db_client, "daniel")
    response = await _login(db_client, "daniel", {"X-Client": "tv"})
    assert response.status_code == 422


async def test_web_refresh_rotates_the_cookie_and_old_token_revokes_the_family(
    db_client: AsyncClient,
) -> None:
    await register(db_client, "daniel")
    first = _cookie_value(await _login(db_client, "daniel", WEB))
    rotated = await _post_with_refresh_cookie(db_client, REFRESH, first, WEB)
    assert rotated.status_code == 200
    second = _cookie_value(rotated)
    assert second != first
    assert "refresh_token" not in rotated.json()
    reuse = await _post_with_refresh_cookie(db_client, REFRESH, first, WEB)
    assert reuse.status_code == 401
    after_reuse = await _post_with_refresh_cookie(db_client, REFRESH, second, WEB)
    assert after_reuse.status_code == 401


async def test_web_refresh_requires_the_client_header_and_a_trusted_origin(
    db_client: AsyncClient,
) -> None:
    await register(db_client, "daniel")
    token = _cookie_value(await _login(db_client, "daniel", WEB))
    no_header = await _post_with_refresh_cookie(db_client, REFRESH, token, {})
    assert no_header.status_code == 403
    foreign = await _post_with_refresh_cookie(
        db_client, REFRESH, token, {**WEB, "Origin": "https://evil.example"}
    )
    assert foreign.status_code == 403
    missing_cookie = await db_client.post(REFRESH, headers=WEB)
    assert missing_cookie.status_code == 401


async def test_mobile_refresh_uses_the_body_and_rotates(db_client: AsyncClient) -> None:
    await register(db_client, "daniel")
    token = (await _login(db_client, "daniel", MOBILE)).json()["refresh_token"]
    rotated = await db_client.post(
        REFRESH, headers=MOBILE, json={"refresh_token": token, "client": "mobile"}
    )
    assert rotated.status_code == 200
    assert rotated.json()["refresh_token"] != token
    reuse = await db_client.post(REFRESH, headers=MOBILE, json={"refresh_token": token})
    assert reuse.status_code == 401
    empty = await db_client.post(REFRESH, headers=MOBILE)
    assert empty.status_code == 401


async def test_expired_refresh_token_is_rejected(
    db_client: AsyncClient, db_sessionmaker: async_sessionmaker[AsyncSession]
) -> None:
    await register(db_client, "daniel")
    token = (await _login(db_client, "daniel", MOBILE)).json()["refresh_token"]
    async with db_sessionmaker() as session:
        await session.execute(
            update(RefreshToken).values(expires_at=datetime.now(UTC) - timedelta(days=1))
        )
        await session.commit()
    response = await db_client.post(REFRESH, headers=MOBILE, json={"refresh_token": token})
    assert response.status_code == 401


async def test_logout_revokes_the_family_and_clears_the_cookie(
    db_client: AsyncClient, db_sessionmaker: async_sessionmaker[AsyncSession]
) -> None:
    await register(db_client, "daniel")
    token = _cookie_value(await _login(db_client, "daniel", WEB))
    response = await _post_with_refresh_cookie(db_client, LOGOUT, token, WEB)
    assert response.status_code == 204
    assert "__host-refresh=" in response.headers["set-cookie"].lower()
    assert "max-age=0" in response.headers["set-cookie"].lower()
    after = await _post_with_refresh_cookie(db_client, REFRESH, token, WEB)
    assert after.status_code == 401
    async with db_sessionmaker() as session:
        rows = (await session.scalars(select(RefreshToken))).all()
    assert rows
    assert all(row.revoked_at is not None for row in rows)


async def test_refresh_tokens_are_stored_hashed(
    db_client: AsyncClient, db_sessionmaker: async_sessionmaker[AsyncSession]
) -> None:
    await register(db_client, "daniel")
    token = (await _login(db_client, "daniel", MOBILE)).json()["refresh_token"]
    async with db_sessionmaker() as session:
        stored = (await session.scalars(select(RefreshToken.token_hash))).all()
    assert token not in stored
    assert all(len(value) == 64 for value in stored)


async def test_login_is_rate_limited(
    db_client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("AURELIA_AUTH_RATE_LIMIT_PER_MINUTE", "3")
    get_settings.cache_clear()
    reset_rate_limits()
    statuses = []
    for _ in range(4):
        response = await db_client.post(LOGIN, json={"username": "x", "password": "y"})
        statuses.append(response.status_code)
    assert statuses[:3] == [401, 401, 401]
    assert statuses[3] == 429
    assert int(response.headers["Retry-After"]) >= 1
    assert response.json()["error"]["code"] == "rate_limited"


async def test_rotation_links_the_replaced_token_to_its_replacement(
    db_client: AsyncClient, db_sessionmaker: async_sessionmaker[AsyncSession]
) -> None:
    await register(db_client, "daniel")
    token = (await _login(db_client, "daniel", MOBILE)).json()["refresh_token"]
    rotated = await db_client.post(REFRESH, headers=MOBILE, json={"refresh_token": token})
    assert rotated.status_code == 200
    async with db_sessionmaker() as session:
        rows = (await session.scalars(select(RefreshToken))).all()
    assert len(rows) == 2
    old = next(row for row in rows if row.revoked_at is not None)
    new = next(row for row in rows if row.revoked_at is None)
    assert old.token_hash == hash_refresh_token(token)
    assert old.family_id == new.family_id
    assert old.replaced_by == new.id
    assert new.replaced_by is None


async def test_issue_tokens_starts_a_new_family_with_a_hashed_refresh_token(
    db_client: AsyncClient, db_sessionmaker: async_sessionmaker[AsyncSession]
) -> None:
    await register(db_client, "daniel")
    async with db_sessionmaker() as session:
        user = (await session.scalars(select(User))).one()
        access_token, expires_in, refresh_token = await issue_tokens(session, user, get_settings())
        rows = (await session.scalars(select(RefreshToken))).all()
    assert access_token
    assert expires_in == 900
    assert [row.token_hash for row in rows] == [hash_refresh_token(refresh_token)]
    assert rows[0].user_id == user.id
    assert rows[0].revoked_at is None
