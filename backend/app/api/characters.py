import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Response

from app.api.deps import CurrentUser, DbSession
from app.schemas.character import (
    CharacterCreate,
    CharacterOut,
    CharacterSummary,
    CharacterUpdate,
)
from app.services import characters as characters_service

router = APIRouter(prefix="/characters", tags=["characters"])


@router.get("", response_model=list[CharacterSummary])
async def list_characters(
    user: CurrentUser,
    session: DbSession,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[CharacterSummary]:
    rows = await characters_service.list_characters(session, user, limit, offset)
    return [CharacterSummary.model_validate(row) for row in rows]


@router.post("", status_code=201, response_model=CharacterOut)
async def create_character(
    payload: CharacterCreate,
    response: Response,
    user: CurrentUser,
    session: DbSession,
) -> CharacterOut:
    row, created = await characters_service.create_character(session, user, payload)
    if not created:
        response.status_code = 200
    return CharacterOut.model_validate(row)


@router.get("/{character_id}", response_model=CharacterOut)
async def get_character(
    character_id: uuid.UUID, user: CurrentUser, session: DbSession
) -> CharacterOut:
    row = await characters_service.get_character(session, user, character_id)
    return CharacterOut.model_validate(row)


@router.put("/{character_id}", response_model=CharacterOut)
async def update_character(
    character_id: uuid.UUID,
    payload: CharacterUpdate,
    user: CurrentUser,
    session: DbSession,
) -> CharacterOut:
    row = await characters_service.update_character(session, user, character_id, payload)
    return CharacterOut.model_validate(row)


@router.delete("/{character_id}", status_code=204, response_class=Response)
async def delete_character(
    character_id: uuid.UUID, user: CurrentUser, session: DbSession
) -> Response:
    await characters_service.delete_character(session, user, character_id)
    return Response(status_code=204)
