from functools import lru_cache
from typing import Literal, Self

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

DEV_JWT_SECRET = "dev-only-change-me"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="AURELIA_",
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    environment: str = "dev"
    database_url: str = "postgresql+asyncpg://aurelia:aurelia@localhost:5432/aurelia"
    redis_url: str = "redis://localhost:6379/0"
    jwt_secret: SecretStr = Field(default=SecretStr(DEV_JWT_SECRET))
    jwt_algorithm: str = "HS256"
    access_token_ttl_seconds: int = Field(default=900, ge=60)
    refresh_token_ttl_days: int = Field(default=30, ge=1)
    auth_rate_limit_per_minute: int = Field(default=10, ge=1)
    auth_rate_limit_per_ip_per_minute: int = Field(default=30, ge=1)
    rate_limit_backend: Literal["redis", "memory"] = "redis"
    task_max_retries: int = Field(default=3, ge=0)
    snapshot_keep_versions: int = Field(default=20, ge=1)
    snapshot_daily_window_days: int = Field(default=7, ge=0)
    task_visibility_timeout_seconds: int = Field(default=3600, ge=1)
    cors_origins: list[str] = Field(default_factory=list)
    log_level: str = "INFO"

    @model_validator(mode="after")
    def _reject_dev_secret_in_prod(self) -> Self:
        if self.environment == "prod" and self.jwt_secret.get_secret_value() == DEV_JWT_SECRET:
            raise ValueError("AURELIA_JWT_SECRET must be set when AURELIA_ENVIRONMENT=prod")
        return self

    @model_validator(mode="after")
    def _reject_memory_rate_limit_in_prod(self) -> Self:
        if self.environment == "prod" and self.rate_limit_backend == "memory":
            raise ValueError(
                "AURELIA_RATE_LIMIT_BACKEND=memory is not allowed when AURELIA_ENVIRONMENT=prod"
            )
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
