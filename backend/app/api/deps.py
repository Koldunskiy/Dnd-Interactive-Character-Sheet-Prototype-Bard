from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.core.security import decode_access_token
from app.db.session import get_session
from app.models.user import User

_bearer = HTTPBearer(auto_error=False)
_bearer_dep = Depends(_bearer)
_session_dep = Depends(get_session)
_settings_dep = Depends(get_settings)


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = _bearer_dep,
    session: AsyncSession = _session_dep,
    settings: Settings = _settings_dep,
) -> User:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise AppError(401, "unauthorized", "Authentication required")
    user_id = decode_access_token(credentials.credentials, settings)
    user = await session.scalar(select(User).where(User.id == user_id))
    if user is None:
        raise AppError(401, "unauthorized", "Authentication required")
    return user
