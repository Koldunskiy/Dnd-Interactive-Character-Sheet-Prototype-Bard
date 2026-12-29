from typing import Annotated

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import AppError
from app.core.security import decode_access_token
from app.db.session import get_session
from app.models.user import User

_bearer = HTTPBearer(auto_error=False)

DbSession = Annotated[AsyncSession, Depends(get_session)]


async def get_current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    session: DbSession,
) -> User:
    if credentials is None:
        raise AppError(401, "unauthorized", "Требуется авторизация")
    user_id = decode_access_token(credentials.credentials, get_settings())
    user = await session.get(User, user_id)
    if user is None:
        raise AppError(401, "unauthorized", "Недействительный токен")
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]
