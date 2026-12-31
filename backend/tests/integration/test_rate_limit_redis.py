import asyncio
import os
import subprocess
import sys
from collections.abc import Iterator
from pathlib import Path
from urllib.parse import urlparse

import pytest
import redis
from httpx import AsyncClient

from app.core import rate_limit
from app.core.config import get_settings
from app.core.errors import AppError
from app.core.rate_limit import RateWindow, enforce_rate_limits
from tests.api.helpers import PASSWORD

REDIS_URL = os.environ.get("AURELIA_TEST_REDIS_URL")
BACKEND_DIR = Path(__file__).resolve().parents[2]

pytestmark = pytest.mark.skipif(REDIS_URL is None, reason="AURELIA_TEST_REDIS_URL is not set")

CHILD = """
import asyncio
import sys

from app.core.config import get_settings
from app.core.errors import AppError
from app.core.rate_limit import RateWindow, enforce_rate_limits


async def main() -> None:
    allowed = 0
    for _ in range(int(sys.argv[1])):
        try:
            await enforce_rate_limits([RateWindow("live", "processes", 5)], get_settings())
            allowed += 1
        except AppError as error:
            assert error.status_code == 429
    print(allowed)


asyncio.run(main())
"""


@pytest.fixture
def live_redis(monkeypatch: pytest.MonkeyPatch) -> Iterator["redis.Redis"]:
    assert REDIS_URL is not None
    database = urlparse(REDIS_URL).path.lstrip("/")
    assert database.isdigit() and int(database) != 0, "the integration Redis database must not be 0"
    client = redis.Redis.from_url(REDIS_URL)
    client.flushdb()
    monkeypatch.setenv("AURELIA_RATE_LIMIT_BACKEND", "redis")
    monkeypatch.setenv("AURELIA_REDIS_URL", REDIS_URL)
    get_settings.cache_clear()
    yield client
    client.flushdb()
    client.close()


async def test_the_limit_blocks_and_reports_retry_after(live_redis: "redis.Redis") -> None:
    window = RateWindow("live", "one", 3)
    settings = get_settings()
    for _ in range(3):
        await enforce_rate_limits([window], settings)
    with pytest.raises(AppError) as error:
        await enforce_rate_limits([window], settings)
    assert error.value.status_code == 429
    assert error.value.headers is not None
    assert 1 <= int(error.value.headers["Retry-After"]) <= 60


async def test_the_window_slides(
    live_redis: "redis.Redis", monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(rate_limit, "WINDOW_SECONDS", 1)
    window = RateWindow("live", "slide", 2)
    settings = get_settings()
    await enforce_rate_limits([window], settings)
    await enforce_rate_limits([window], settings)
    with pytest.raises(AppError):
        await enforce_rate_limits([window], settings)
    await asyncio.sleep(1.3)
    await enforce_rate_limits([window], settings)


async def test_a_denial_records_nothing_and_keys_expire(live_redis: "redis.Redis") -> None:
    first = RateWindow("live", "a", 1)
    second = RateWindow("live", "b", 5)
    settings = get_settings()
    await enforce_rate_limits([first, second], settings)
    for _ in range(3):
        with pytest.raises(AppError):
            await enforce_rate_limits([first, second], settings)
    assert live_redis.zcard(first.key) == 1
    assert live_redis.zcard(second.key) == 1
    ttl = live_redis.pttl(second.key)
    assert isinstance(ttl, int) and 0 < ttl <= 60_000


async def test_concurrent_requests_never_exceed_the_limit(live_redis: "redis.Redis") -> None:
    window = RateWindow("live", "race", 10)
    settings = get_settings()
    results = await asyncio.gather(
        *[enforce_rate_limits([window], settings) for _ in range(50)], return_exceptions=True
    )
    allowed = [result for result in results if result is None]
    denied = [
        result for result in results if isinstance(result, AppError) and result.status_code == 429
    ]
    assert len(allowed) == 10
    assert len(denied) == 40


def test_two_processes_share_one_limit(live_redis: "redis.Redis") -> None:
    assert REDIS_URL is not None
    env = {key: value for key, value in os.environ.items() if not key.startswith("AURELIA_")}
    env.update(
        AURELIA_REDIS_URL=REDIS_URL, AURELIA_RATE_LIMIT_BACKEND="redis", PYTHONUNBUFFERED="1"
    )
    children = [
        subprocess.Popen(
            [sys.executable, "-c", CHILD, "5"],
            cwd=BACKEND_DIR,
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
        )
        for _ in range(2)
    ]
    outputs = [child.communicate(timeout=60)[0] for child in children]
    for child, output in zip(children, outputs, strict=True):
        assert child.returncode == 0, output
    assert sum(int(output.strip().splitlines()[-1]) for output in outputs) == 5


async def test_the_login_limit_is_enforced_through_redis(
    pg_client: AsyncClient, live_redis: "redis.Redis", monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("AURELIA_AUTH_RATE_LIMIT_PER_MINUTE", "3")
    get_settings.cache_clear()
    responses = [
        await pg_client.post(
            "/api/v1/auth/login", json={"username": "nobody", "password": PASSWORD}
        )
        for _ in range(4)
    ]
    assert [response.status_code for response in responses] == [401, 401, 401, 429]
    assert responses[-1].json()["error"]["code"] == "rate_limited"
    assert len(live_redis.keys("aurelia:rl:*")) == 2
