import json
import uuid
from typing import Any

from httpx import AsyncClient
from pytest import MonkeyPatch
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.clock import utcnow
from app.models.character import Character
from app.schemas.character import MAX_SHEET_BYTES
from app.services import sync as sync_service
from tests.api.helpers import sheet
from tests.api.test_sync import PULL, new_user


async def _seed(
    sessionmaker: async_sessionmaker[AsyncSession], owner_id: uuid.UUID, count: int, notes: str = ""
) -> None:
    async with sessionmaker() as session:
        for sequence in range(1, count + 1):
            session.add(
                Character(
                    id=uuid.uuid4(),
                    owner_id=owner_id,
                    name=f"n{sequence}",
                    schema_version=1,
                    data=sheet(notes={"text": notes}),
                    version=1,
                    change_seq=sequence,
                    updated_at=utcnow(),
                )
            )
        await session.commit()


def _cost(item: dict[str, Any]) -> int:
    return len(json.dumps(item, separators=(",", ":"), ensure_ascii=False).encode("utf-8")) + 1


async def _walk(client: AsyncClient, headers: dict[str, str]) -> list[dict[str, Any]]:
    pages: list[dict[str, Any]] = []
    cursor = 0
    for _ in range(20):
        page = (await client.get(PULL, params={"cursor": cursor}, headers=headers)).json()
        pages.append(page)
        if not page["has_more"]:
            return pages
        assert page["next_cursor"] > cursor
        cursor = page["next_cursor"]
    raise AssertionError("the walk did not finish")


async def test_a_page_is_cut_at_the_byte_limit_and_continues_from_the_last_sequence(
    db_client: AsyncClient,
    db_sessionmaker: async_sessionmaker[AsyncSession],
    monkeypatch: MonkeyPatch,
) -> None:
    headers, user_id = await new_user(db_client, "daniel")
    await _seed(db_sessionmaker, user_id, 6, notes="x" * 500)
    everything = (await db_client.get(PULL, headers=headers)).json()
    costs = {_cost(item) for item in everything["items"]}
    assert len(costs) == 1
    cost = costs.pop()
    limit = cost * 2 + cost // 2
    monkeypatch.setattr(sync_service, "PULL_MAX_BYTES", limit)

    pages = await _walk(db_client, headers)

    assert [len(page["items"]) for page in pages] == [2, 2, 2]
    assert [page["has_more"] for page in pages] == [True, True, False]
    assert [page["next_cursor"] for page in pages] == [2, 4, 4]
    for page in pages:
        assert sum(_cost(item) for item in page["items"]) <= limit
    delivered = [item["change_seq"] for page in pages for item in page["items"]]
    assert delivered == [1, 2, 3, 4, 5, 6]


async def test_a_record_larger_than_the_limit_is_still_delivered_alone(
    db_client: AsyncClient,
    db_sessionmaker: async_sessionmaker[AsyncSession],
    monkeypatch: MonkeyPatch,
) -> None:
    headers, user_id = await new_user(db_client, "daniel")
    await _seed(db_sessionmaker, user_id, 3)
    monkeypatch.setattr(sync_service, "PULL_MAX_BYTES", 10)

    pages = await _walk(db_client, headers)

    assert [len(page["items"]) for page in pages] == [1, 1, 1]
    assert [page["has_more"] for page in pages] == [True, True, False]
    assert [page["next_cursor"] for page in pages] == [1, 2, 2]


async def test_has_more_is_exact_when_the_count_limit_is_reached_exactly(
    db_client: AsyncClient, db_sessionmaker: async_sessionmaker[AsyncSession]
) -> None:
    headers, user_id = await new_user(db_client, "daniel")
    await _seed(db_sessionmaker, user_id, 100)

    page = (await db_client.get(PULL, params={"limit": 100}, headers=headers)).json()

    assert len(page["items"]) == 100
    assert page["has_more"] is False
    assert page["next_cursor"] == 50


async def test_an_empty_page_keeps_the_cursor(db_client: AsyncClient) -> None:
    headers, _ = await new_user(db_client, "daniel")

    page = (await db_client.get(PULL, params={"cursor": 7}, headers=headers)).json()

    assert page == {"items": [], "next_cursor": 7, "has_more": False}


def test_the_default_page_limit_is_one_mebibyte_and_fits_the_largest_sheet() -> None:
    assert sync_service.PULL_MAX_BYTES == 1_048_576
    assert sync_service.PULL_MAX_BYTES >= MAX_SHEET_BYTES + 4096
