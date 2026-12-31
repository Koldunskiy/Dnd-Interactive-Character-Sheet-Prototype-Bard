import uuid
from datetime import date, datetime, timedelta

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import as_utc, utcnow
from app.models.snapshot import CharacterSnapshot

DELETE_CHUNK = 500


async def purge_snapshots(
    session: AsyncSession,
    keep_versions: int,
    window_days: int,
    now: datetime | None = None,
) -> int:
    window_start = (now or utcnow()) - timedelta(days=window_days)
    rows = await session.execute(
        select(
            CharacterSnapshot.id, CharacterSnapshot.character_id, CharacterSnapshot.created_at
        ).order_by(CharacterSnapshot.character_id, CharacterSnapshot.version.desc())
    )
    doomed: list[int] = []
    current: uuid.UUID | None = None
    position = 0
    days: set[date] = set()
    for snapshot_id, character_id, created_at in rows:
        if character_id != current:
            current = character_id
            position = 0
            days = set()
        position += 1
        created = as_utc(created_at)
        in_window = window_days > 0 and created >= window_start
        if position <= keep_versions:
            if in_window:
                days.add(created.date())
            continue
        if in_window and created.date() not in days:
            days.add(created.date())
            continue
        doomed.append(snapshot_id)
    for start in range(0, len(doomed), DELETE_CHUNK):
        chunk = doomed[start : start + DELETE_CHUNK]
        await session.execute(delete(CharacterSnapshot).where(CharacterSnapshot.id.in_(chunk)))
    await session.commit()
    return len(doomed)
