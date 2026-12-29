import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.character import CharacterOut


class CampaignCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)


class CampaignOut(BaseModel):
    id: uuid.UUID
    title: str
    role: str
    created_at: datetime


class MemberAdd(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    role: Literal["dm", "player"] = "player"


class MemberOut(BaseModel):
    user_id: uuid.UUID
    username: str
    role: str


class CharacterAttach(BaseModel):
    character_id: uuid.UUID


class CampaignCharacterOut(BaseModel):
    owner_username: str
    character: CharacterOut
