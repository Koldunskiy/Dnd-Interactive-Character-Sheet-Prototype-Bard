import uuid

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import utcnow
from app.core.errors import AppError
from app.core.usernames import normalize_username
from app.models.campaign import Campaign, CampaignCharacter, CampaignMember
from app.models.character import Character
from app.models.user import User


def _campaign_not_found() -> AppError:
    return AppError(404, "not_found", "Кампания не найдена")


async def create_campaign(session: AsyncSession, owner: User, title: str) -> Campaign:
    campaign = Campaign(
        id=uuid.uuid4(),
        owner_id=owner.id,
        title=title,
        created_at=utcnow(),
    )
    session.add(campaign)
    session.add(
        CampaignMember(
            campaign_id=campaign.id,
            user_id=owner.id,
            role="dm",
        )
    )
    await session.commit()
    return campaign


async def list_campaigns(session: AsyncSession, user: User) -> list[tuple[Campaign, str]]:
    rows = await session.execute(
        select(Campaign, CampaignMember.role)
        .join(CampaignMember, CampaignMember.campaign_id == Campaign.id)
        .where(CampaignMember.user_id == user.id)
        .order_by(Campaign.created_at.desc(), Campaign.id)
    )
    return [(campaign, role) for campaign, role in rows.all()]


async def get_membership(
    session: AsyncSession, campaign_id: uuid.UUID, user: User
) -> CampaignMember:
    member = await session.get(CampaignMember, (campaign_id, user.id))
    if member is None:
        raise _campaign_not_found()
    return member


async def list_members(
    session: AsyncSession, campaign_id: uuid.UUID, user: User
) -> list[tuple[CampaignMember, str]]:
    await get_membership(session, campaign_id, user)
    rows = await session.execute(
        select(CampaignMember, User.username)
        .join(User, User.id == CampaignMember.user_id)
        .where(CampaignMember.campaign_id == campaign_id)
        .order_by(User.username)
    )
    return [(member, username) for member, username in rows.all()]


async def add_member(
    session: AsyncSession,
    campaign_id: uuid.UUID,
    actor: User,
    username: str,
    role: str,
) -> tuple[CampaignMember, str]:
    membership = await get_membership(session, campaign_id, actor)
    if membership.role != "dm":
        raise AppError(
            403,
            "forbidden",
            "Только мастер может добавлять участников",
        )
    target = await session.scalar(select(User).where(User.username == normalize_username(username)))
    if target is None:
        raise AppError(404, "not_found", "Пользователь не найден")
    if await session.get(CampaignMember, (campaign_id, target.id)) is not None:
        raise AppError(
            409,
            "already_member",
            "Пользователь уже участник кампании",
        )
    member = CampaignMember(
        campaign_id=campaign_id,
        user_id=target.id,
        role=role,
    )
    session.add(member)
    try:
        await session.commit()
    except IntegrityError as error:
        await session.rollback()
        raise AppError(
            409,
            "already_member",
            "Пользователь уже участник кампании",
        ) from error
    return member, target.username


async def attach_character(
    session: AsyncSession,
    campaign_id: uuid.UUID,
    user: User,
    character_id: uuid.UUID,
) -> bool:
    await get_membership(session, campaign_id, user)
    character = await session.scalar(
        select(Character).where(
            Character.id == character_id,
            Character.owner_id == user.id,
            Character.deleted_at.is_(None),
        )
    )
    if character is None:
        raise AppError(404, "not_found", "Персонаж не найден")
    if (
        await session.get(
            CampaignCharacter,
            (campaign_id, character_id),
        )
        is not None
    ):
        return False
    session.add(
        CampaignCharacter(
            campaign_id=campaign_id,
            character_id=character_id,
        )
    )
    try:
        await session.commit()
    except IntegrityError:
        await session.rollback()
        return False
    return True


async def list_campaign_characters(
    session: AsyncSession,
    campaign_id: uuid.UUID,
    user: User,
) -> list[tuple[Character, str]]:
    membership = await get_membership(session, campaign_id, user)
    statement = (
        select(Character, User.username)
        .join(
            CampaignCharacter,
            CampaignCharacter.character_id == Character.id,
        )
        .join(User, User.id == Character.owner_id)
        .where(
            CampaignCharacter.campaign_id == campaign_id,
            Character.deleted_at.is_(None),
        )
        .order_by(User.username, Character.name)
    )
    if membership.role != "dm":
        statement = statement.where(Character.owner_id == user.id)
    rows = await session.execute(statement)
    return [(character, username) for character, username in rows.all()]
