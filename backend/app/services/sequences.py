from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.character import Character


async def next_change_seq(session: AsyncSession) -> int:
    if session.get_bind().dialect.name == "postgresql":
        result = await session.execute(text("SELECT nextval('characters_change_seq')"))
        return int(result.scalar_one())
    result = await session.execute(select(func.coalesce(func.max(Character.change_seq), 0) + 1))
    return int(result.scalar_one())
