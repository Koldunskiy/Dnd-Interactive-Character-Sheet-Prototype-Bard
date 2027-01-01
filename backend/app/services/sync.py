import hashlib
import json
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, cast

from sqlalchemy import delete, select, update
from sqlalchemy.engine import CursorResult
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import as_utc, utcnow
from app.core.errors import AppError
from app.core.metrics import SYNC_CONFLICTS_TOTAL
from app.models.applied_op import AppliedOp
from app.models.character import Character
from app.models.idempotency import IdempotencyKey
from app.models.snapshot import CharacterSnapshot
from app.models.user import User
from app.schemas.character import validate_sheet_data
from app.schemas.sync import PullItem, PullResponse, SyncChange, SyncPushRequest
from app.services.json_patch import PatchError, apply_patch, split_pointer
from app.services.sequences import next_change_seq
from app.services.sync_rules import OVERLAP, critical_conflicts, diff_paths, value_at

IDEMPOTENCY_STALE_SECONDS = 60
MAX_APPLY_ATTEMPTS = 5
RETENTION = timedelta(hours=24)
PULL_MAX_BYTES = 1_048_576


@dataclass(frozen=True)
class PushOutcome:
    response: dict[str, Any]
    replayed: bool


def _rowcount(result: Any) -> int:
    return cast(CursorResult[Any], result).rowcount


def request_hash(payload: SyncPushRequest) -> str:
    canonical = json.dumps(
        payload.model_dump(mode="json"), sort_keys=True, separators=(",", ":"), ensure_ascii=False
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _in_progress() -> AppError:
    return AppError(
        409,
        "in_progress",
        "A request with this key is still being processed",
        headers={"Retry-After": "1"},
    )


async def _claim_key(
    session: AsyncSession, user_id: uuid.UUID, key: str, digest: str
) -> dict[str, Any] | None:
    for _ in range(2):
        now = utcnow()
        session.add(
            IdempotencyKey(
                user_id=user_id, key=key, request_hash=digest, status="in_progress", created_at=now
            )
        )
        try:
            await session.commit()
            return None
        except IntegrityError:
            await session.rollback()
        row = await session.scalar(
            select(IdempotencyKey)
            .where(IdempotencyKey.user_id == user_id, IdempotencyKey.key == key)
            .execution_options(populate_existing=True)
        )
        if row is None:
            continue
        if row.request_hash != digest:
            raise AppError(
                422,
                "idempotency_key_reuse",
                "Idempotency key was already used with a different request body",
            )
        if row.status == "done" and row.response is not None:
            return row.response
        age = (now - as_utc(row.created_at)).total_seconds()
        if age < IDEMPOTENCY_STALE_SECONDS:
            raise _in_progress()
        takeover = await session.execute(
            update(IdempotencyKey)
            .where(
                IdempotencyKey.user_id == user_id,
                IdempotencyKey.key == key,
                IdempotencyKey.status == "in_progress",
                IdempotencyKey.created_at == row.created_at,
            )
            .values(created_at=now)
        )
        if _rowcount(takeover) != 1:
            await session.rollback()
            raise _in_progress()
        await session.commit()
        return None
    raise _in_progress()


async def _finish_key(
    session: AsyncSession, user_id: uuid.UUID, key: str, response: dict[str, Any]
) -> None:
    await session.execute(
        update(IdempotencyKey)
        .where(IdempotencyKey.user_id == user_id, IdempotencyKey.key == key)
        .values(status="done", response=response)
    )
    await session.commit()


def _rejected(
    change: SyncChange, code: str, message: str, *, retryable: bool = False
) -> dict[str, Any]:
    return {
        "op_id": str(change.op_id),
        "status": "rejected",
        "error": {"code": code, "message": message, "retryable": retryable},
    }


async def _load_character(
    session: AsyncSession, user_id: uuid.UUID, character_id: uuid.UUID
) -> Character | None:
    return await session.scalar(
        select(Character)
        .where(Character.id == character_id, Character.owner_id == user_id)
        .execution_options(populate_existing=True)
    )


async def _try_apply(
    session: AsyncSession, user_id: uuid.UUID, change: SyncChange
) -> dict[str, Any] | None:
    row = await _load_character(session, user_id, change.character_id)
    if row is None:
        return _rejected(change, "not_found", "Character not found")
    applied = await session.scalar(
        select(AppliedOp)
        .where(AppliedOp.op_id == change.op_id, AppliedOp.character_id == row.id)
        .execution_options(populate_existing=True)
    )
    if applied is not None:
        return {
            "op_id": str(change.op_id),
            "status": "applied",
            "version": applied.version,
            "change_seq": row.change_seq,
            "rebased": False,
            "replayed": True,
        }
    if row.deleted_at is not None:
        return _rejected(change, "character_deleted", "Character was deleted")
    if change.base_version > row.version:
        return _rejected(
            change, "invalid_base_version", "base_version is greater than the server version"
        )
    patch = [operation.model_dump(exclude_unset=True) for operation in change.patch]
    try:
        for entry in patch:
            if split_pointer(entry["path"])[0] == "ui":
                raise PatchError("patch must not touch /ui")
    except PatchError as error:
        return _rejected(change, "invalid_patch", str(error))
    rebased = False
    if change.base_version != row.version:
        snapshot = await session.scalar(
            select(CharacterSnapshot).where(
                CharacterSnapshot.character_id == row.id,
                CharacterSnapshot.version == change.base_version,
            )
        )
        if snapshot is None:
            return _rejected(
                change,
                "base_version_unknown",
                "Base version snapshot is unavailable",
            )
        conflicts = critical_conflicts(
            [entry["path"] for entry in patch], diff_paths(snapshot.data, row.data)
        )
        if conflicts:
            return {
                "op_id": str(change.op_id),
                "status": "conflict",
                "version": row.version,
                "conflicts": [
                    {"path": path, "server_value": value_at(row.data, path)} for path in conflicts
                ],
            }
        rebased = True
    try:
        new_data = apply_patch(row.data, patch)
        validate_sheet_data(new_data)
    except (PatchError, ValueError) as error:
        return _rejected(change, "invalid_patch", str(error))
    now = utcnow()
    new_version = row.version + 1
    session.add(
        CharacterSnapshot(character_id=row.id, version=new_version, data=new_data, created_at=now)
    )
    session.add(
        AppliedOp(op_id=change.op_id, character_id=row.id, version=new_version, created_at=now)
    )
    try:
        await session.flush()
        sequence = await next_change_seq(session)
        result = await session.execute(
            update(Character)
            .where(
                Character.id == row.id,
                Character.version == row.version,
                Character.deleted_at.is_(None),
            )
            .values(data=new_data, version=new_version, change_seq=sequence, updated_at=now)
            .execution_options(synchronize_session=False)
        )
        if _rowcount(result) != 1:
            await session.rollback()
            return None
        await session.commit()
    except IntegrityError:
        await session.rollback()
        return None
    return {
        "op_id": str(change.op_id),
        "status": "applied",
        "version": new_version,
        "change_seq": sequence,
        "rebased": rebased,
    }


async def _apply_change(
    session: AsyncSession, user_id: uuid.UUID, change: SyncChange
) -> dict[str, Any]:
    for _ in range(MAX_APPLY_ATTEMPTS):
        outcome = await _try_apply(session, user_id, change)
        if outcome is not None:
            return outcome
    return _rejected(
        change,
        "concurrent_update",
        "Character is being modified concurrently, retry later",
        retryable=True,
    )


async def push(
    session: AsyncSession, user: User, key: str, payload: SyncPushRequest
) -> PushOutcome:
    user_id = user.id
    stored = await _claim_key(session, user_id, key, request_hash(payload))
    if stored is not None:
        return PushOutcome(stored, True)
    results = [await _apply_change(session, user_id, change) for change in payload.changes]
    response: dict[str, Any] = {"results": results}
    await _finish_key(session, user_id, key, response)
    conflicts = sum(1 for item in results if item["status"] == "conflict")
    if conflicts:
        SYNC_CONFLICTS_TOTAL.inc(conflicts)
    return PushOutcome(response, False)


def _pull_item(row: Character) -> PullItem:
    deleted = row.deleted_at is not None
    return PullItem(
        id=row.id,
        client_key=row.client_key,
        name=row.name,
        version=row.version,
        change_seq=row.change_seq,
        schema_version=row.schema_version,
        data=None if deleted else row.data,
        deleted=deleted,
    )


async def pull(session: AsyncSession, user: User, cursor: int, limit: int) -> PullResponse:
    user_id = user.id
    rows = list(
        await session.scalars(
            select(Character)
            .where(Character.owner_id == user_id, Character.change_seq > cursor)
            .order_by(Character.change_seq)
            .limit(limit + 1)
        )
    )
    items: list[PullItem] = []
    used = 0
    for row in rows[:limit]:
        item = _pull_item(row)
        cost = len(item.model_dump_json().encode("utf-8")) + 1
        if items and used + cost > PULL_MAX_BYTES:
            break
        items.append(item)
        used += cost
    if not items:
        return PullResponse(items=[], next_cursor=cursor, has_more=False)
    has_more = len(items) < len(rows)
    last = items[-1].change_seq
    next_cursor = last if has_more else max(cursor, last - OVERLAP)
    return PullResponse(items=items, next_cursor=next_cursor, has_more=has_more)


async def purge_expired(session: AsyncSession, now: datetime | None = None) -> dict[str, int]:
    cutoff = (now or utcnow()) - RETENTION
    operations = await session.execute(delete(AppliedOp).where(AppliedOp.created_at < cutoff))
    keys = await session.execute(delete(IdempotencyKey).where(IdempotencyKey.created_at < cutoff))
    await session.commit()
    return {"applied_ops": _rowcount(operations), "idempotency_keys": _rowcount(keys)}
