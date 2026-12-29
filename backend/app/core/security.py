import hashlib
import secrets
import uuid
from datetime import datetime, timedelta
from typing import cast

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerificationError, VerifyMismatchError

from app.core.clock import as_utc, utcnow
from app.core.config import Settings
from app.core.errors import AppError

_password_hasher = PasswordHasher()
DUMMY_PASSWORD_HASH = _password_hasher.hash("dummy-password-for-timing")


def hash_password(password: str) -> str:
    return _password_hasher.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    try:
        return cast("bool", _password_hasher.verify(password_hash, password))
    except (VerificationError, VerifyMismatchError, ValueError):
        return False


def create_access_token(
    user_id: uuid.UUID,
    settings: Settings,
    now: object | None = None,
) -> tuple[str, int]:
    issued_at = as_utc(now) if isinstance(now, datetime) else utcnow()
    expires_at = issued_at + timedelta(seconds=settings.access_token_ttl_seconds)
    payload = {
        "sub": str(user_id),
        "iat": issued_at,
        "exp": expires_at,
        "typ": "access",
    }
    token = jwt.encode(
        payload,
        settings.jwt_secret.get_secret_value(),
        algorithm=settings.jwt_algorithm,
    )
    return token, settings.access_token_ttl_seconds


def decode_access_token(token: str, settings: Settings) -> uuid.UUID:
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret.get_secret_value(),
            algorithms=[settings.jwt_algorithm],
        )
        if payload.get("typ") != "access":
            raise AppError(401, "unauthorized", "Authentication required")
        return uuid.UUID(str(payload["sub"]))
    except AppError:
        raise
    except (jwt.PyJWTError, KeyError, ValueError, TypeError):
        raise AppError(401, "unauthorized", "Authentication required") from None


def generate_refresh_token() -> str:
    return secrets.token_urlsafe(48)


def hash_refresh_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()
