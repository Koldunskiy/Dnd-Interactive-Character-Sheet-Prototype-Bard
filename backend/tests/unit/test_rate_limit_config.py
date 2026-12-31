import pytest
from pydantic import SecretStr

from app.core.config import Settings

SECRET = SecretStr("test-only-jwt-secret-with-at-least-32-bytes")


def test_defaults_use_redis_and_the_documented_limits(monkeypatch: pytest.MonkeyPatch) -> None:
    for name in (
        "AURELIA_RATE_LIMIT_BACKEND",
        "AURELIA_AUTH_RATE_LIMIT_PER_MINUTE",
        "AURELIA_AUTH_RATE_LIMIT_PER_IP_PER_MINUTE",
    ):
        monkeypatch.delenv(name, raising=False)
    settings = Settings(_env_file=None)
    assert settings.rate_limit_backend == "redis"
    assert settings.auth_rate_limit_per_minute == 10
    assert settings.auth_rate_limit_per_ip_per_minute == 30


def test_the_memory_backend_is_rejected_in_prod() -> None:
    with pytest.raises(ValueError, match="AURELIA_RATE_LIMIT_BACKEND"):
        Settings(_env_file=None, environment="prod", jwt_secret=SECRET, rate_limit_backend="memory")


def test_the_redis_backend_is_accepted_in_prod() -> None:
    settings = Settings(
        _env_file=None, environment="prod", jwt_secret=SECRET, rate_limit_backend="redis"
    )
    assert settings.rate_limit_backend == "redis"


def test_the_memory_backend_is_accepted_in_dev() -> None:
    settings = Settings(_env_file=None, environment="dev", rate_limit_backend="memory")
    assert settings.rate_limit_backend == "memory"
