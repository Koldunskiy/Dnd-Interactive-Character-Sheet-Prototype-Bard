import pytest
from pydantic import ValidationError

from app.core.config import DEV_JWT_SECRET, Settings


def test_defaults_are_local_and_safe() -> None:
    settings = Settings(_env_file=None)
    assert settings.environment == "dev"
    assert settings.database_url.startswith("postgresql+asyncpg://")
    assert settings.cors_origins == []
    assert settings.jwt_secret.get_secret_value() == DEV_JWT_SECRET


def test_environment_overrides_use_the_aurelia_prefix(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AURELIA_DATABASE_URL", "postgresql+asyncpg://u:p@db:5432/x")
    monkeypatch.setenv("AURELIA_CORS_ORIGINS", '["https://app.example.com"]')
    settings = Settings(_env_file=None)
    assert settings.database_url == "postgresql+asyncpg://u:p@db:5432/x"
    assert settings.cors_origins == ["https://app.example.com"]


def test_prod_rejects_the_dev_secret(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AURELIA_ENVIRONMENT", "prod")
    monkeypatch.setenv("AURELIA_RATE_LIMIT_BACKEND", "redis")
    with pytest.raises(ValidationError):
        Settings(_env_file=None)


def test_prod_accepts_an_explicit_secret(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AURELIA_ENVIRONMENT", "prod")
    monkeypatch.setenv("AURELIA_RATE_LIMIT_BACKEND", "redis")
    monkeypatch.setenv("AURELIA_JWT_SECRET", "x" * 40)
    assert Settings(_env_file=None).environment == "prod"


def test_secret_is_not_leaked_by_repr() -> None:
    assert DEV_JWT_SECRET not in repr(Settings(_env_file=None))
