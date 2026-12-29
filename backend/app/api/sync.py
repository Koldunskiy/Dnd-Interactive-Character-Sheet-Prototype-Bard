import uuid
from typing import Annotated

from fastapi import APIRouter, Header, Query
from fastapi.responses import JSONResponse

from app.api.deps import CurrentUser, DbSession
from app.core.errors import AppError
from app.schemas.sync import PullResponse, SyncPushRequest, SyncPushResponse
from app.services import sync as sync_service

router = APIRouter(prefix="/sync", tags=["sync"])


def _validated_key(raw: str | None) -> str:
    if raw is None or raw.strip() == "":
        raise AppError(400, "validation_error", "Заголовок Idempotency-Key обязателен")
    try:
        return str(uuid.UUID(raw.strip()))
    except ValueError as error:
        raise AppError(400, "validation_error", "Idempotency-Key должен быть UUID") from error


@router.post("/push", response_model=SyncPushResponse, response_model_exclude_unset=True)
async def push(
    payload: SyncPushRequest,
    user: CurrentUser,
    session: DbSession,
    idempotency_key: Annotated[str | None, Header()] = None,
) -> JSONResponse:
    key = _validated_key(idempotency_key)
    outcome = await sync_service.push(session, user, key, payload)
    headers = {"Idempotency-Replayed": "true"} if outcome.replayed else None
    return JSONResponse(outcome.response, headers=headers)


@router.get("/pull", response_model=PullResponse)
async def pull(
    user: CurrentUser,
    session: DbSession,
    cursor: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=100, le=500)] = 200,
) -> PullResponse:
    return await sync_service.pull(session, user, cursor, limit)
