from typing import Any

import pytest
from httpx import AsyncClient, Response
from redis.exceptions import ConnectionError as RedisConnectionError

from app.core.config import get_settings
from app.core.rate_limit import reset_rate_limits
from tests.api.helpers import PASSWORD, register

REGISTER = "/api/v1/auth/register"
LOGIN = "/api/v1/auth/login"
REFRESH = "/api/v1/auth/refresh"
LOGOUT = "/api/v1/auth/logout"
WEB = {"X-Client": "web"}
MOBILE = {"X-Client": "mobile"}


class FakeRedis:
    def __init__(self) -> None:
        self.closed = False

    async def eval(self, *args: Any) -> Any:
        raise RedisConnectionError("down")

    async def aclose(self) -> None:
        self.closed = True


def _limits(monkeypatch: pytest.MonkeyPatch, *, pair: int = 1000, ip: int = 1000) -> None:
    monkeypatch.setenv("AURELIA_AUTH_RATE_LIMIT_PER_MINUTE", str(pair))
    monkeypatch.setenv("AURELIA_AUTH_RATE_LIMIT_PER_IP_PER_MINUTE", str(ip))
    get_settings.cache_clear()
    reset_rate_limits()


def _outage(monkeypatch: pytest.MonkeyPatch) -> FakeRedis:
    fake = FakeRedis()
    monkeypatch.setenv("AURELIA_RATE_LIMIT_BACKEND", "redis")
    get_settings.cache_clear()
    monkeypatch.setattr("app.core.rate_limit._open_client", lambda url: fake)
    return fake


def _recover(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AURELIA_RATE_LIMIT_BACKEND", "memory")
    get_settings.cache_clear()


async def _login(
    client: AsyncClient, username: str, headers: dict[str, str] | None = None
) -> Response:
    return await client.post(
        LOGIN, json={"username": username, "password": PASSWORD}, headers=headers
    )


async def _register(client: AsyncClient, username: str) -> Response:
    return await client.post(REGISTER, json={"username": username, "password": PASSWORD})


async def test_login_ip_window_counts_all_logins_from_one_ip(
    db_client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    _limits(monkeypatch, ip=3)
    responses = [await _login(db_client, name) for name in ("aaa", "bbb", "ccc", "ddd")]
    assert [response.status_code for response in responses] == [401, 401, 401, 429]
    assert responses[-1].json()["error"]["code"] == "rate_limited"
    assert int(responses[-1].headers["Retry-After"]) >= 1


async def test_login_pair_window_is_independent_of_other_logins(
    db_client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    _limits(monkeypatch, pair=2)
    responses = [await _login(db_client, name) for name in ("aaa", "aaa", "aaa", "bbb")]
    assert [response.status_code for response in responses] == [401, 401, 429, 401]


async def test_register_is_rate_limited_by_ip(
    db_client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    _limits(monkeypatch, ip=2)
    responses = [await _register(db_client, name) for name in ("alice", "bobby", "carol")]
    assert [response.status_code for response in responses] == [201, 201, 429]
    assert responses[-1].json()["error"]["code"] == "rate_limited"
    assert int(responses[-1].headers["Retry-After"]) >= 1


async def test_login_and_register_use_separate_buckets(
    db_client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    _limits(monkeypatch, ip=2)
    first = await _login(db_client, "aaa")
    second = await _login(db_client, "bbb")
    third = await _login(db_client, "ccc")
    created = await _register(db_client, "alice")
    assert [first.status_code, second.status_code, third.status_code] == [401, 401, 429]
    assert created.status_code == 201


async def test_refresh_and_logout_are_not_rate_limited(
    db_client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    _limits(monkeypatch, pair=1, ip=1)
    refreshed = [await db_client.post(REFRESH, headers=WEB) for _ in range(3)]
    logged_out = [await db_client.post(LOGOUT, headers=WEB) for _ in range(3)]
    assert [response.status_code for response in refreshed] == [401, 401, 401]
    assert [response.status_code for response in logged_out] == [204, 204, 204]


async def test_forwarded_for_header_does_not_change_the_client_ip(
    db_client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    _limits(monkeypatch, ip=2)
    responses = [
        await _login(db_client, "aaa", {"X-Forwarded-For": address})
        for address in ("1.1.1.1", "2.2.2.2", "3.3.3.3")
    ]
    assert [response.status_code for response in responses] == [401, 401, 429]


async def test_login_fails_closed_when_redis_is_unavailable(
    db_client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    fake = _outage(monkeypatch)
    response = await _login(db_client, "aaa")
    assert response.status_code == 503
    assert response.json()["error"]["code"] == "service_unavailable"
    assert response.headers["Retry-After"] == "5"
    assert fake.closed


async def test_register_fails_closed_and_creates_no_user(
    db_client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    _outage(monkeypatch)
    blocked = await _register(db_client, "alice")
    assert blocked.status_code == 503
    assert blocked.json()["error"]["code"] == "service_unavailable"
    assert blocked.headers["Retry-After"] == "5"
    _recover(monkeypatch)
    created = await _register(db_client, "alice")
    assert created.status_code == 201


async def test_refresh_and_logout_work_while_redis_is_down(
    db_client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    await register(db_client, "alice")
    login = await _login(db_client, "alice", MOBILE)
    token = login.json()["refresh_token"]
    _outage(monkeypatch)
    rotated = await db_client.post(REFRESH, headers=MOBILE, json={"refresh_token": token})
    assert rotated.status_code == 200
    new_token = rotated.json()["refresh_token"]
    logout = await db_client.post(LOGOUT, headers=MOBILE, json={"refresh_token": new_token})
    assert logout.status_code == 204
