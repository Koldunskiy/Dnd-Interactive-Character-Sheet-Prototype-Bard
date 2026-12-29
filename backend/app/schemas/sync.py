import uuid
from typing import Any, Literal

from pydantic import BaseModel, Field


class PatchOperation(BaseModel):
    op: Literal["add", "replace", "remove"]
    path: str = Field(max_length=512)
    value: Any = None


class SyncChange(BaseModel):
    op_id: uuid.UUID
    character_id: uuid.UUID
    base_version: int = Field(ge=1)
    patch: list[PatchOperation] = Field(min_length=1, max_length=200)


class SyncPushRequest(BaseModel):
    device_id: uuid.UUID
    changes: list[SyncChange] = Field(min_length=1, max_length=100)


class SyncConflict(BaseModel):
    path: str
    server_value: Any = None


class SyncError(BaseModel):
    code: str
    message: str
    retryable: bool = False


class SyncResult(BaseModel):
    op_id: uuid.UUID
    status: Literal["applied", "conflict", "rejected"]
    version: int | None = None
    change_seq: int | None = None
    rebased: bool | None = None
    replayed: bool | None = None
    conflicts: list[SyncConflict] | None = None
    error: SyncError | None = None


class SyncPushResponse(BaseModel):
    results: list[SyncResult]


class PullItem(BaseModel):
    id: uuid.UUID
    client_key: str | None
    name: str
    version: int
    change_seq: int
    schema_version: int
    data: dict[str, Any] | None
    deleted: bool


class PullResponse(BaseModel):
    items: list[PullItem]
    next_cursor: int
    has_more: bool
