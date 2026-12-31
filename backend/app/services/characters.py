import uuid
from collections.abc import Callable
from typing import Any, cast

from sqlalchemy import select, update
from sqlalchemy.engine import CursorResult
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import utcnow
from app.core.errors import AppError
from app.models.character import Character
from app.models.snapshot import CharacterSnapshot
from app.models.user import User
from app.schemas.character import CharacterCreate, CharacterUpdate
from app.services.sequences import next_change_seq

CURRENT_SCHEMA_VERSION = 1
SHEET_MIGRATIONS: dict[int, Callable[[dict[str, Any]], dict[str, Any]]] = {}


def _unsupported(version: int) -> AppError:
    return AppError(
        422,
        "unsupported_schema_version",
        "Sheet schema version is not supported",
        {"schema_version": version, "supported": CURRENT_SCHEMA_VERSION},
    )


def migrate_sheet(data: dict[str, Any], schema_version: int) -> tuple[dict[str, Any], int]:
    if schema_version > CURRENT_SCHEMA_VERSION:
        raise _unsupported(schema_version)
    version = schema_version
    result = data
    while version < CURRENT_SCHEMA_VERSION:
        migration = SHEET_MIGRATIONS.get(version)
        if migration is None:
            raise _unsupported(schema_version)
        result = migration(result)
        version += 1
    return result, version


def _rowcount(result: Any) -> int:
    return cast(CursorResult[Any], result).rowcount


def _not_found() -> AppError:
    return AppError(404, "not_found", "Character not found")


async def _get_owned(session: AsyncSession, owner: User, character_id: uuid.UUID) -> Character:
    row = await session.scalar(
        select(Character).where(
            Character.id == character_id,
            Character.owner_id == owner.id,
            Character.deleted_at.is_(None),
        )
    )
    if row is None:
        raise _not_found()
    return row


async def list_characters(
    session: AsyncSession, owner: User, limit: int, offset: int
) -> list[Character]:
    rows = await session.scalars(
        select(Character)
        .where(Character.owner_id == owner.id, Character.deleted_at.is_(None))
        .order_by(Character.updated_at.desc(), Character.id)
        .limit(limit)
        .offset(offset)
    )
    return list(rows)


async def get_character(session: AsyncSession, owner: User, character_id: uuid.UUID) -> Character:
    return await _get_owned(session, owner, character_id)


async def create_character(
    session: AsyncSession, owner: User, payload: CharacterCreate
) -> tuple[Character, bool]:
    if payload.client_key is not None:
        existing = await _find_by_client_key(session, owner, payload.client_key)
        if existing is not None:
            return _reuse(existing)
    if payload.id is not None:
        by_id = await session.get(Character, payload.id)
        if by_id is not None:
            if by_id.owner_id == owner.id and by_id.deleted_at is None:
                return by_id, False
            raise AppError(409, "id_taken", "Character id is already taken")
    data, schema_version = migrate_sheet(payload.data, payload.schema_version)
    now = utcnow()
    character = Character(
        id=payload.id or uuid.uuid4(),
        owner_id=owner.id,
        client_key=payload.client_key,
        name=payload.name,
        schema_version=schema_version,
        data=data,
        version=1,
        change_seq=await next_change_seq(session),
        updated_at=now,
    )
    session.add(character)
    session.add(CharacterSnapshot(character_id=character.id, version=1, data=data, created_at=now))
    try:
        await session.commit()
    except IntegrityError as error:
        await session.rollback()
        if payload.client_key is not None:
            existing = await _find_by_client_key(session, owner, payload.client_key)
            if existing is not None:
                return _reuse(existing)
        raise AppError(409, "conflict", "Character already exists") from error
    return character, True


async def _find_by_client_key(
    session: AsyncSession, owner: User, client_key: str
) -> Character | None:
    return await session.scalar(
        select(Character).where(Character.owner_id == owner.id, Character.client_key == client_key)
    )


def _reuse(existing: Character) -> tuple[Character, bool]:
    if existing.deleted_at is not None:
        raise AppError(409, "character_deleted", "A character with this key was deleted")
    return existing, False


async def update_character(
    session: AsyncSession,
    owner: User,
    character_id: uuid.UUID,
    payload: CharacterUpdate,
) -> Character:
    row = await _get_owned(session, owner, character_id)
    if payload.schema_version is None:
        data, schema_version = payload.data, row.schema_version
    else:
        data, schema_version = migrate_sheet(payload.data, payload.schema_version)
    new_version = payload.base_version + 1
    now = utcnow()
    values: dict[str, Any] = {
        "data": data,
        "schema_version": schema_version,
        "version": new_version,
        "change_seq": await next_change_seq(session),
        "updated_at": now,
    }
    if payload.name is not None:
        values["name"] = payload.name
    result = await session.execute(
        update(Character)
        .where(
            Character.id == row.id,
            Character.owner_id == owner.id,
            Character.version == payload.base_version,
            Character.deleted_at.is_(None),
        )
        .values(**values)
        .execution_options(synchronize_session=False)
    )
    if _rowcount(result) != 1:
        await session.rollback()
        raise await _version_conflict(session, character_id)
    session.add(
        CharacterSnapshot(
            character_id=row.id,
            version=new_version,
            data=data,
            created_at=now,
        )
    )
    try:
        await session.commit()
    except IntegrityError as error:
        await session.rollback()
        raise await _version_conflict(session, character_id) from error
    await session.refresh(row)
    return row


async def _version_conflict(session: AsyncSession, character_id: uuid.UUID) -> AppError:
    current = await session.scalar(select(Character.version).where(Character.id == character_id))
    return AppError(409, "version_conflict", "Version is outdated", {"version": current})


async def delete_character(session: AsyncSession, owner: User, character_id: uuid.UUID) -> None:
    now = utcnow()
    result = await session.execute(
        update(Character)
        .where(
            Character.id == character_id,
            Character.owner_id == owner.id,
            Character.deleted_at.is_(None),
        )
        .values(
            deleted_at=now,
            version=Character.version + 1,
            change_seq=await next_change_seq(session),
            updated_at=now,
        )
        .execution_options(synchronize_session=False)
    )
    if _rowcount(result) != 1:
        await session.rollback()
        raise _not_found()
    await session.commit()
