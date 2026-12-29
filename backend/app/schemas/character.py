import json
import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, field_validator

MAX_SHEET_BYTES = 256 * 1024


def validate_sheet_data(data: dict[str, Any]) -> dict[str, Any]:
    if "ui" in data:
        raise ValueError("data must not contain the ui key")
    if len(json.dumps(data, ensure_ascii=False).encode("utf-8")) > MAX_SHEET_BYTES:
        raise ValueError("data is larger than 256 KB")
    return data


class CharacterCreate(BaseModel):
    id: uuid.UUID | None = None
    client_key: str | None = Field(default=None, min_length=1, max_length=100)
    name: str = Field(min_length=1, max_length=200)
    schema_version: int = Field(default=1, ge=1)
    data: dict[str, Any]

    @field_validator("data")
    @classmethod
    def _check_data(cls, value: dict[str, Any]) -> dict[str, Any]:
        return validate_sheet_data(value)


class CharacterUpdate(BaseModel):
    base_version: int = Field(ge=1)
    name: str | None = Field(default=None, min_length=1, max_length=200)
    schema_version: int | None = Field(default=None, ge=1)
    data: dict[str, Any]

    @field_validator("data")
    @classmethod
    def _check_data(cls, value: dict[str, Any]) -> dict[str, Any]:
        return validate_sheet_data(value)


class CharacterSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    client_key: str | None
    name: str
    schema_version: int
    version: int
    change_seq: int
    updated_at: datetime


class CharacterOut(CharacterSummary):
    data: dict[str, Any]
    deleted_at: datetime | None
