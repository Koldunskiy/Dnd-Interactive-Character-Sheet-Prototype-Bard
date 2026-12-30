import asyncio
from collections.abc import Awaitable, Callable

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.config import get_settings


async def _run[T](work: Callable[[AsyncSession], Awaitable[T]]) -> T:
    engine = create_async_engine(get_settings().database_url, poolclass=NullPool)
    try:
        async with async_sessionmaker(engine, expire_on_commit=False)() as session:
            return await work(session)
    finally:
        await engine.dispose()


def run_in_session[T](work: Callable[[AsyncSession], Awaitable[T]]) -> T:
    return asyncio.run(_run(work))
