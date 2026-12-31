import uuid
from datetime import timedelta
from typing import Any, cast

from sqlalchemy import select, update
from sqlalchemy.engine import CursorResult
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import as_utc, utcnow
from app.core.config import Settings
from app.core.errors import AppError
from app.core.security import (
    DUMMY_PASSWORD_HASH,
    create_access_token,
    generate_refresh_token,
    hash_password,
    hash_refresh_token,
    verify_password,
)
from app.models.refresh_token import RefreshToken
from app.models.user import User


def _rowcount(result: Any) -> int:
    return cast(CursorResult[Any], result).rowcount


async def register_user(
    session: AsyncSession,
    username: str,
    password: str,
) -> User:
    normalized = username.lower()
    user = User(username=normalized, password_hash=hash_password(password))
    session.add(user)
    try:
        await session.flush()
    except IntegrityError:
        await session.rollback()
        raise AppError(409, "username_taken", "Username is already taken") from None
    await session.commit()
    await session.refresh(user)
    return user


async def authenticate_user(
    session: AsyncSession,
    username: str,
    password: str,
    settings: Settings,
) -> tuple[User, str, int, str | None, str]:
    normalized = username.lower()
    user = await session.scalar(select(User).where(User.username == normalized))
    if user is None:
        verify_password(DUMMY_PASSWORD_HASH, password)
    elif not verify_password(user.password_hash, password):
        user = None
    if user is None:
        raise AppError(
            401,
            "invalid_credentials",
            "Invalid username or password",
        )

    access_token, expires_in = create_access_token(user.id, settings)
    refresh_token = generate_refresh_token()
    family_id = uuid.uuid4()
    now = utcnow()
    record = RefreshToken(
        user_id=user.id,
        family_id=family_id,
        token_hash=hash_refresh_token(refresh_token),
        expires_at=now + timedelta(days=settings.refresh_token_ttl_days),
    )
    session.add(record)
    await session.commit()
    return user, access_token, expires_in, refresh_token, str(family_id)


async def issue_tokens(
    session: AsyncSession,
    user: User,
    settings: Settings,
) -> tuple[str, int, str]:
    access_token, expires_in = create_access_token(user.id, settings)
    refresh_token = generate_refresh_token()
    family_id = uuid.uuid4()
    record = RefreshToken(
        user_id=user.id,
        family_id=family_id,
        token_hash=hash_refresh_token(refresh_token),
        expires_at=utcnow() + timedelta(days=settings.refresh_token_ttl_days),
    )
    session.add(record)
    await session.commit()
    return access_token, expires_in, refresh_token


async def _revoke_family(
    session: AsyncSession,
    family_id: uuid.UUID,
) -> None:
    await session.execute(
        update(RefreshToken)
        .where(
            RefreshToken.family_id == family_id,
            RefreshToken.revoked_at.is_(None),
        )
        .values(revoked_at=utcnow())
    )


async def rotate_refresh_token(
    session: AsyncSession,
    raw_token: str,
    settings: Settings,
) -> tuple[User, str, int, str]:
    token_hash = hash_refresh_token(raw_token)
    record = await session.scalar(select(RefreshToken).where(RefreshToken.token_hash == token_hash))
    unauthorized = AppError(401, "unauthorized", "Invalid or expired refresh token")
    if record is None:
        raise unauthorized
    if record.revoked_at is not None:
        await _revoke_family(session, record.family_id)
        await session.commit()
        raise unauthorized
    if as_utc(record.expires_at) <= utcnow():
        await _revoke_family(session, record.family_id)
        await session.commit()
        raise unauthorized

    user = await session.scalar(select(User).where(User.id == record.user_id))
    if user is None:
        raise unauthorized

    new_refresh_token = generate_refresh_token()
    replacement = RefreshToken(
        id=uuid.uuid4(),
        user_id=user.id,
        family_id=record.family_id,
        token_hash=hash_refresh_token(new_refresh_token),
        expires_at=utcnow() + timedelta(days=settings.refresh_token_ttl_days),
    )
    claimed = await session.execute(
        update(RefreshToken)
        .where(RefreshToken.id == record.id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=utcnow(), replaced_by=replacement.id)
        .execution_options(synchronize_session=False)
    )
    if _rowcount(claimed) != 1:
        await _revoke_family(session, record.family_id)
        await session.commit()
        raise unauthorized
    session.add(replacement)
    await session.commit()
    access_token, expires_in = create_access_token(user.id, settings)
    return user, access_token, expires_in, new_refresh_token


async def revoke_refresh_token(
    session: AsyncSession,
    raw_token: str,
) -> None:
    record = await session.scalar(
        select(RefreshToken).where(RefreshToken.token_hash == hash_refresh_token(raw_token))
    )
    if record is not None:
        await _revoke_family(session, record.family_id)
        await session.commit()
