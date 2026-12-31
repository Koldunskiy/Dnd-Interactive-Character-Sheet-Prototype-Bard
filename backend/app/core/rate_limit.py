import hashlib
import logging
import math
import time
import uuid
from collections.abc import Sequence
from dataclasses import dataclass

from redis.asyncio import Redis
from redis.exceptions import RedisError

from app.core.config import Settings
from app.core.errors import AppError

logger = logging.getLogger("app.rate_limit")

WINDOW_SECONDS = 60
KEY_PREFIX = "aurelia:rl"
UNAVAILABLE_RETRY_AFTER_SECONDS = 5
REDIS_TIMEOUT_SECONDS = 1.0

# KEYS[i]: window keys. ARGV[1]: window in ms, ARGV[2]: unique member, ARGV[2+i]: limit of KEYS[i].
# Both windows are checked first; the request is recorded only when every window allows it.
_SLIDING_WINDOW_LUA = """
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local window = tonumber(ARGV[1])
local member = ARGV[2]
local retry = 0
for i = 1, #KEYS do
  redis.call('ZREMRANGEBYSCORE', KEYS[i], '-inf', now - window)
  local count = redis.call('ZCARD', KEYS[i])
  local limit = tonumber(ARGV[i + 2])
  if count >= limit then
    local oldest = redis.call('ZRANGE', KEYS[i], 0, 0, 'WITHSCORES')
    local wait = tonumber(oldest[2]) + window - now
    if wait > retry then
      retry = wait
    end
  end
end
if retry > 0 then
  return {0, retry}
end
for i = 1, #KEYS do
  redis.call('ZADD', KEYS[i], now, member)
  redis.call('PEXPIRE', KEYS[i], window)
end
return {1, 0}
"""

_windows: dict[str, list[float]] = {}


@dataclass(frozen=True)
class RateWindow:
    name: str
    subject: str
    limit: int

    @property
    def key(self) -> str:
        digest = hashlib.sha256(self.subject.encode("utf-8")).hexdigest()[:32]
        return f"{KEY_PREFIX}:{self.name}:{digest}"


def reset_rate_limits() -> None:
    _windows.clear()


def _rate_limited(retry_after: int) -> AppError:
    return AppError(
        429,
        "rate_limited",
        "Too many requests",
        headers={"Retry-After": str(max(1, retry_after))},
    )


def check_rate_limit(key: str, limit: int, now: float | None = None) -> None:
    moment = time.monotonic() if now is None else now
    cutoff = moment - 60.0
    timestamps = [value for value in _windows.get(key, []) if value > cutoff]
    if len(timestamps) >= limit:
        retry_after = max(1, math.ceil(60.0 - (moment - timestamps[0])))
        raise AppError(
            429,
            "rate_limited",
            "Too many requests",
            headers={"Retry-After": str(retry_after)},
        )
    timestamps.append(moment)
    _windows[key] = timestamps


def _enforce_memory(windows: Sequence[RateWindow], now: float | None = None) -> None:
    moment = time.monotonic() if now is None else now
    cutoff = moment - float(WINDOW_SECONDS)
    pruned: dict[str, list[float]] = {}
    retry_after = 0
    for window in windows:
        timestamps = [value for value in _windows.get(window.key, []) if value > cutoff]
        pruned[window.key] = timestamps
        if len(timestamps) >= window.limit:
            wait = math.ceil(WINDOW_SECONDS - (moment - timestamps[0]))
            retry_after = max(retry_after, wait)
    if retry_after > 0:
        raise _rate_limited(retry_after)
    for window in windows:
        timestamps = pruned[window.key]
        timestamps.append(moment)
        _windows[window.key] = timestamps


def _open_client(url: str) -> Redis:
    return Redis.from_url(
        url,
        socket_connect_timeout=REDIS_TIMEOUT_SECONDS,
        socket_timeout=REDIS_TIMEOUT_SECONDS,
    )


async def _enforce_redis(windows: Sequence[RateWindow], redis_url: str) -> None:
    keys = [window.key for window in windows]
    limits = [str(window.limit) for window in windows]
    client = _open_client(redis_url)
    try:
        raw = await client.eval(
            _SLIDING_WINDOW_LUA,
            len(keys),
            *keys,
            str(WINDOW_SECONDS * 1000),
            uuid.uuid4().hex,
            *limits,
        )
        allowed = int(raw[0]) == 1
        wait_ms = int(raw[1])
    except (RedisError, OSError, TimeoutError) as error:
        logger.error(
            "rate limiter backend unavailable",
            extra={"error_type": type(error).__name__},
        )
        raise AppError(
            503,
            "service_unavailable",
            "Rate limiter is unavailable",
            headers={"Retry-After": str(UNAVAILABLE_RETRY_AFTER_SECONDS)},
        ) from error
    finally:
        await client.aclose()
    if not allowed:
        raise _rate_limited(math.ceil(wait_ms / 1000))


async def enforce_rate_limits(windows: Sequence[RateWindow], settings: Settings) -> None:
    if settings.rate_limit_backend == "memory":
        _enforce_memory(windows)
        return
    await _enforce_redis(windows, settings.redis_url)
