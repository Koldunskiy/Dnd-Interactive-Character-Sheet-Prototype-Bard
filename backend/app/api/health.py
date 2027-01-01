from collections.abc import Awaitable
from typing import Any, cast

from fastapi import APIRouter, Response, status
from redis.asyncio import Redis
from sqlalchemy import text

from app.core.config import get_settings
from app.core.metrics import CONTENT_TYPE_LATEST, render_metrics
from app.db.session import get_engine

router = APIRouter(tags=["ops"])


@router.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


async def check_database() -> bool:
    try:
        async with get_engine().connect() as connection:
            await connection.execute(text("SELECT 1"))
    except Exception:
        return False
    return True


async def check_redis() -> bool:
    client = Redis.from_url(get_settings().redis_url)
    try:
        return bool(await cast("Awaitable[Any]", client.ping()))
    except Exception:
        return False
    finally:
        await client.aclose()


@router.get("/health/ready")
async def ready(response: Response) -> dict[str, str]:
    database_ok = await check_database()
    redis_ok = await check_redis()
    body = {
        "status": "ready" if database_ok and redis_ok else "unavailable",
        "database": "ok" if database_ok else "down",
        "redis": "ok" if redis_ok else "down",
    }
    if not (database_ok and redis_ok):
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    return body


@router.get("/metrics", include_in_schema=False)
async def metrics() -> Response:
    return Response(content=render_metrics(), media_type=CONTENT_TYPE_LATEST)
