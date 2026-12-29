import re
import uuid

from pydantic import BaseModel, ConfigDict, Field, field_validator


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class RegisterRequest(StrictModel):
    username: str = Field(min_length=3, max_length=32)
    password: str = Field(min_length=10, max_length=128)

    @field_validator("username")
    @classmethod
    def validate_username(cls, value: str) -> str:
        if not re.fullmatch(r"[A-Za-z0-9_]{3,32}", value):
            raise ValueError("Username must contain 3-32 Latin letters, digits or underscores")
        return value


class RegisterResponse(StrictModel):
    id: uuid.UUID
    username: str


class LoginRequest(StrictModel):
    username: str = Field(min_length=1, max_length=32)
    password: str = Field(min_length=1, max_length=128)


class RefreshRequest(StrictModel):
    refresh_token: str | None = None
    client: str | None = None


class TokenResponse(StrictModel):
    access_token: str
    expires_in: int
    refresh_token: str | None = None
