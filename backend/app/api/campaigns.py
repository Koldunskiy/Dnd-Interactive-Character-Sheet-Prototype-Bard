import uuid

from fastapi import APIRouter, Response

from app.api.deps import CurrentUser, DbSession
from app.schemas.campaign import (
    CampaignCharacterOut,
    CampaignCreate,
    CampaignOut,
    CharacterAttach,
    MemberAdd,
    MemberOut,
)
from app.schemas.character import CharacterOut
from app.services import campaigns as campaigns_service

router = APIRouter(prefix="/campaigns", tags=["campaigns"])


@router.get("", response_model=list[CampaignOut])
async def list_campaigns(user: CurrentUser, session: DbSession) -> list[CampaignOut]:
    rows = await campaigns_service.list_campaigns(session, user)
    return [
        CampaignOut(
            id=campaign.id,
            title=campaign.title,
            role=role,
            created_at=campaign.created_at,
        )
        for campaign, role in rows
    ]


@router.post("", status_code=201, response_model=CampaignOut)
async def create_campaign(
    payload: CampaignCreate,
    user: CurrentUser,
    session: DbSession,
) -> CampaignOut:
    campaign = await campaigns_service.create_campaign(session, user, payload.title)
    return CampaignOut(
        id=campaign.id,
        title=campaign.title,
        role="dm",
        created_at=campaign.created_at,
    )


@router.get("/{campaign_id}/members", response_model=list[MemberOut])
async def list_members(
    campaign_id: uuid.UUID,
    user: CurrentUser,
    session: DbSession,
) -> list[MemberOut]:
    rows = await campaigns_service.list_members(session, campaign_id, user)
    return [
        MemberOut(
            user_id=member.user_id,
            username=name,
            role=member.role,
        )
        for member, name in rows
    ]


@router.post("/{campaign_id}/members", status_code=201, response_model=MemberOut)
async def add_member(
    campaign_id: uuid.UUID,
    payload: MemberAdd,
    user: CurrentUser,
    session: DbSession,
) -> MemberOut:
    member, username = await campaigns_service.add_member(
        session,
        campaign_id,
        user,
        payload.username,
        payload.role,
    )
    return MemberOut(
        user_id=member.user_id,
        username=username,
        role=member.role,
    )


@router.post(
    "/{campaign_id}/characters",
    status_code=201,
    response_model=CharacterAttach,
)
async def attach_character(
    campaign_id: uuid.UUID,
    payload: CharacterAttach,
    response: Response,
    user: CurrentUser,
    session: DbSession,
) -> CharacterAttach:
    created = await campaigns_service.attach_character(
        session,
        campaign_id,
        user,
        payload.character_id,
    )
    if not created:
        response.status_code = 200
    return payload


@router.get(
    "/{campaign_id}/characters",
    response_model=list[CampaignCharacterOut],
)
async def list_campaign_characters(
    campaign_id: uuid.UUID,
    user: CurrentUser,
    session: DbSession,
) -> list[CampaignCharacterOut]:
    rows = await campaigns_service.list_campaign_characters(session, campaign_id, user)
    return [
        CampaignCharacterOut(
            owner_username=username,
            character=CharacterOut.model_validate(row),
        )
        for row, username in rows
    ]
