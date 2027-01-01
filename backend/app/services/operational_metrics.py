import asyncio
import json
import logging
import time
from collections.abc import Awaitable
from typing import Any, cast

from redis.asyncio import Redis
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.metrics import PUBLISHED_AT_HEADER, QUEUE_NAME, OperationalSnapshot
from app.models.job_failure import JobFailure

SOURCE_TIMEOUT_SECONDS = 2.0

logger = logging.getLogger(__name__)


def queue_age_seconds(raw: str | bytes | None, now: float) -> float | None:
    if raw is None:
        return None
    try:
        message = json.loads(raw)
    except ValueError:
        return None
    headers = message.get("headers") if isinstance(message, dict) else None
    stamp = headers.get(PUBLISHED_AT_HEADER) if isinstance(headers, dict) else None
    if isinstance(stamp, bool) or not isinstance(stamp, int | float):
        return None
    return max(0.0, now - float(stamp))


async def read_queue(client: Any, now: float) -> tuple[int, float | None]:
    depth = int(await cast("Awaitable[Any]", client.llen(QUEUE_NAME)))
    if depth == 0:
        return 0, 0.0
    oldest = await cast("Awaitable[Any]", client.lindex(QUEUE_NAME, -1))
    if oldest is None:
        return depth, 0.0
    return depth, queue_age_seconds(oldest, now)


async def _queue_state() -> tuple[int, float | None]:
    client = Redis.from_url(
        get_settings().redis_url,
        socket_connect_timeout=SOURCE_TIMEOUT_SECONDS,
        socket_timeout=SOURCE_TIMEOUT_SECONDS,
    )
    try:
        return await read_queue(client, time.time())
    finally:
        await client.aclose()


async def count_dead_letters(session: AsyncSession) -> int:
    return int(await session.scalar(select(func.count()).select_from(JobFailure)) or 0)


async def _guarded[T](work: Awaitable[T], source: str) -> T | None:
    try:
        return await asyncio.wait_for(work, timeout=SOURCE_TIMEOUT_SECONDS)
    except Exception as error:
        logger.warning("metrics source %s is unavailable: %s", source, type(error).__name__)
        return None


async def collect_snapshot(session: AsyncSession) -> OperationalSnapshot:
    queue, dead_letters = await asyncio.gather(
        _guarded(_queue_state(), "redis"),
        _guarded(count_dead_letters(session), "database"),
    )
    return OperationalSnapshot(
        queue_depth=queue[0] if queue is not None else None,
        queue_oldest_age_seconds=queue[1] if queue is not None else None,
        dead_letter_jobs=dead_letters,
    )
