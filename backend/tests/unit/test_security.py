import uuid
from datetime import UTC, datetime, timedelta

import jwt
import pytest
from pydantic import SecretStr

from app.core.config import Settings
from app.core.errors import AppError
from app.core.security import (
    create_access_token,
    decode_access_token,
    generate_refresh_token,
    hash_password,
    hash_refresh_token,
    verify_password,
)


def _settings(secret: str = "s" * 40) -> Settings:
    return Settings(_env_file=None, jwt_secret=SecretStr(secret))


def test_password_hash_is_argon2id_and_verifies() -> None:
    stored = hash_password("correct-horse-battery")
    assert stored.startswith("$argon2id$")
    assert verify_password(stored, "correct-horse-battery") is True
    assert verify_password(stored, "wrong-password-value") is False
    assert verify_password("not-a-hash", "whatever") is False


def test_access_token_round_trip() -> None:
    settings = _settings()
    user_id = uuid.uuid4()
    token, expires_in = create_access_token(user_id, settings)
    assert expires_in == settings.access_token_ttl_seconds
    assert decode_access_token(token, settings) == user_id


def test_expired_token_is_rejected() -> None:
    settings = _settings()
    token, _ = create_access_token(
        uuid.uuid4(), settings, now=datetime.now(UTC) - timedelta(hours=2)
    )
    with pytest.raises(AppError) as error:
        decode_access_token(token, settings)
    assert error.value.status_code == 401


def test_tampered_or_foreign_tokens_are_rejected() -> None:
    settings = _settings()
    token, _ = create_access_token(uuid.uuid4(), settings)
    with pytest.raises(AppError):
        decode_access_token(token + "x", settings)
    with pytest.raises(AppError):
        decode_access_token(token, _settings("o" * 40))
    refresh_like = jwt.encode(
        {
            "sub": str(uuid.uuid4()),
            "iat": datetime.now(UTC),
            "exp": datetime.now(UTC) + timedelta(hours=1),
            "typ": "refresh",
        },
        "s" * 40,
        algorithm="HS256",
    )
    with pytest.raises(AppError):
        decode_access_token(refresh_like, settings)


def test_refresh_tokens_are_random_and_hashed_deterministically() -> None:
    first = generate_refresh_token()
    second = generate_refresh_token()
    assert first != second
    assert len(first) >= 40
    assert hash_refresh_token(first) == hash_refresh_token(first)
    assert hash_refresh_token(first) != first
    assert len(hash_refresh_token(first)) == 64
