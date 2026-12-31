from typing import Any

import pytest
from redis.exceptions import ConnectionError as RedisConnectionError
from redis.exceptions import ResponseError
from redis.exceptions import TimeoutError as RedisTimeoutError

from app.core import rate_limit
from app.core.config import Settings
from app.core.errors import AppError
from app.core.rate_limit import RateWindow, enforce_rate_limits, reset_rate_limits

WINDOWS = [
    RateWindow("login:pair", "1.2.3.4|daniel", 10),
    RateWindow("login:ip", "1.2.3.4", 30),
]


class FakeRedis:
    def __init__(self, result: Any = None, error: Exception | None = None) -> None:
        self.result = result
        self.error = error
        self.calls: list[tuple[Any, ...]] = []
        self.url = ""
        self.closed = False

    async def eval(self, script: str, numkeys: int, *args: str) -> Any:
        self.calls.append((script, numkeys, args))
        if self.error is not None:
            raise self.error
        return self.result

    async def aclose(self) -> None:
        self.closed = True


def _install(monkeypatch: pytest.MonkeyPatch, fake: FakeRedis) -> None:
    def opener(url: str) -> FakeRedis:
        fake.url = url
        return fake

    monkeypatch.setattr(rate_limit, "_open_client", opener)


def _settings(**values: Any) -> Settings:
    return Settings(_env_file=None, **values)


async def test_an_allowed_request_sends_keys_window_member_and_limits(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake = FakeRedis(result=[1, 0])
    _install(monkeypatch, fake)
    settings = _settings(rate_limit_backend="redis", redis_url="redis://fake:6379/1")
    await enforce_rate_limits(WINDOWS, settings)
    assert fake.url == "redis://fake:6379/1"
    ((script, numkeys, args),) = fake.calls
    assert "redis.call('TIME')" in script
    assert numkeys == 2
    assert list(args[:2]) == [window.key for window in WINDOWS]
    assert args[2] == "60000"
    assert len(args[3]) == 32
    assert list(args[4:]) == ["10", "30"]
    assert fake.closed


@pytest.mark.parametrize(
    ("wait_ms", "expected"), [(1, "1"), (999, "1"), (1500, "2"), (60000, "60")]
)
async def test_a_denied_request_reports_retry_after_in_whole_seconds(
    monkeypatch: pytest.MonkeyPatch, wait_ms: int, expected: str
) -> None:
    fake = FakeRedis(result=[0, wait_ms])
    _install(monkeypatch, fake)
    with pytest.raises(AppError) as error:
        await enforce_rate_limits(WINDOWS, _settings(rate_limit_backend="redis"))
    assert error.value.status_code == 429
    assert error.value.code == "rate_limited"
    assert error.value.headers == {"Retry-After": expected}
    assert fake.closed


@pytest.mark.parametrize(
    "failure",
    [
        RedisConnectionError("down"),
        RedisTimeoutError("slow"),
        TimeoutError("slow"),
        OSError("network"),
        ResponseError("script error"),
    ],
    ids=["connection", "redis-timeout", "timeout", "os-error", "response-error"],
)
async def test_a_backend_failure_is_fail_closed(
    monkeypatch: pytest.MonkeyPatch, failure: Exception
) -> None:
    fake = FakeRedis(error=failure)
    _install(monkeypatch, fake)
    with pytest.raises(AppError) as error:
        await enforce_rate_limits(WINDOWS, _settings(rate_limit_backend="redis"))
    assert error.value.status_code == 503
    assert error.value.code == "service_unavailable"
    assert error.value.headers == {"Retry-After": "5"}
    assert fake.closed


async def test_a_refused_connection_is_fail_closed() -> None:
    settings = _settings(rate_limit_backend="redis", redis_url="redis://127.0.0.1:1/0")
    with pytest.raises(AppError) as error:
        await enforce_rate_limits(WINDOWS, settings)
    assert error.value.status_code == 503
    assert error.value.code == "service_unavailable"


async def test_the_memory_backend_never_opens_redis(monkeypatch: pytest.MonkeyPatch) -> None:
    def refuse(url: str) -> None:
        raise AssertionError("the memory backend must not open Redis")

    monkeypatch.setattr(rate_limit, "_open_client", refuse)
    reset_rate_limits()
    settings = _settings(rate_limit_backend="memory")
    window = RateWindow("t", "a", 1)
    await enforce_rate_limits([window], settings)
    with pytest.raises(AppError) as error:
        await enforce_rate_limits([window], settings)
    assert error.value.status_code == 429


def test_a_memory_denial_does_not_record_the_other_windows() -> None:
    reset_rate_limits()
    first = RateWindow("t", "a", 1)
    second = RateWindow("t", "b", 5)
    rate_limit._enforce_memory([first], now=100.0)
    with pytest.raises(AppError):
        rate_limit._enforce_memory([first, second], now=101.0)
    assert second.key not in rate_limit._windows


def test_the_memory_retry_after_is_the_longest_wait() -> None:
    reset_rate_limits()
    first = RateWindow("t", "a", 1)
    second = RateWindow("t", "b", 1)
    rate_limit._enforce_memory([first], now=100.0)
    rate_limit._enforce_memory([second], now=130.0)
    with pytest.raises(AppError) as error:
        rate_limit._enforce_memory([first, second], now=140.0)
    assert error.value.headers == {"Retry-After": "50"}


def test_window_keys_are_prefixed_hashed_and_distinct() -> None:
    first = RateWindow("login:pair", "1.2.3.4|daniel", 10)
    second = RateWindow("login:pair", "1.2.3.4|other", 10)
    assert first.key.startswith("aurelia:rl:login:pair:")
    assert "daniel" not in first.key
    assert "1.2.3.4" not in first.key
    assert first.key == RateWindow("login:pair", "1.2.3.4|daniel", 1).key
    assert first.key != second.key
