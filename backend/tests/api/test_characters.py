import uuid
from datetime import UTC, datetime, timedelta

from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import get_settings
from app.core.security import create_access_token, decode_access_token
from app.models.character import Character
from app.models.snapshot import CharacterSnapshot
from tests.api.helpers import make_user, sheet

URL = "/api/v1/characters"


async def _create(client: AsyncClient, headers: dict[str, str], **overrides: object) -> dict:
    payload = {"name": "Сара", "data": sheet(), **overrides}
    response = await client.post(URL, json=payload, headers=headers)
    assert response.status_code in (200, 201), response.text
    return response.json()


async def test_authentication_is_required(db_client: AsyncClient) -> None:
    assert (await db_client.get(URL)).status_code == 401
    bad = await db_client.get(URL, headers={"Authorization": "Bearer not-a-token"})
    assert bad.status_code == 401
    assert bad.json()["error"]["code"] == "unauthorized"


async def test_expired_access_token_is_rejected(db_client: AsyncClient) -> None:
    headers = await make_user(db_client, "daniel")
    token = headers["Authorization"].removeprefix("Bearer ")
    me = (await db_client.get(URL, headers=headers)).status_code
    assert me == 200
    user_id = decode_access_token(token, get_settings())
    old, _ = create_access_token(
        user_id, get_settings(), now=datetime.now(UTC) - timedelta(hours=3)
    )
    response = await db_client.get(URL, headers={"Authorization": f"Bearer {old}"})
    assert response.status_code == 401


async def test_create_returns_201_and_the_full_object(db_client: AsyncClient) -> None:
    headers = await make_user(db_client, "daniel")
    response = await db_client.post(
        URL,
        json={"name": "Сара", "client_key": "sara-velaris", "data": sheet()},
        headers=headers,
    )
    assert response.status_code == 201
    body = response.json()
    assert uuid.UUID(body["id"])
    assert body["client_key"] == "sara-velaris"
    assert body["version"] == 1
    assert body["schema_version"] == 1
    assert body["change_seq"] >= 1
    assert body["data"]["profile"]["id"] == "test-hero"
    assert body["deleted_at"] is None


async def test_create_is_idempotent_by_client_key_and_by_id(
    db_client: AsyncClient,
) -> None:
    headers = await make_user(db_client, "daniel")
    first = await _create(db_client, headers, client_key="edvin")
    again = await db_client.post(
        URL,
        json={"name": "Другое имя", "client_key": "edvin", "data": sheet()},
        headers=headers,
    )
    assert again.status_code == 200
    assert again.json()["id"] == first["id"]
    assert again.json()["name"] == "Сара"
    explicit = str(uuid.uuid4())
    one = await db_client.post(
        URL, json={"id": explicit, "name": "A", "data": sheet()}, headers=headers
    )
    two = await db_client.post(
        URL, json={"id": explicit, "name": "A", "data": sheet()}, headers=headers
    )
    assert (one.status_code, two.status_code) == (201, 200)


async def test_foreign_id_collision_and_foreign_access_are_hidden(
    db_client: AsyncClient,
) -> None:
    owner = await make_user(db_client, "daniel")
    other = await make_user(db_client, "mira")
    created = await _create(db_client, owner)
    collision = await db_client.post(
        URL, json={"id": created["id"], "name": "x", "data": sheet()}, headers=other
    )
    assert collision.status_code == 409
    assert collision.json()["error"]["code"] == "id_taken"
    assert (await db_client.get(f"{URL}/{created['id']}", headers=other)).status_code == 404
    update = await db_client.put(
        f"{URL}/{created['id']}",
        json={"base_version": 1, "data": sheet()},
        headers=other,
    )
    assert update.status_code == 404
    assert (await db_client.delete(f"{URL}/{created['id']}", headers=other)).status_code == 404
    assert (await db_client.get(URL, headers=other)).json() == []


async def test_list_returns_summaries_with_pagination(db_client: AsyncClient) -> None:
    headers = await make_user(db_client, "daniel")
    for index in range(3):
        await _create(db_client, headers, name=f"Герой {index}")
    page = await db_client.get(URL, params={"limit": 2, "offset": 0}, headers=headers)
    assert page.status_code == 200
    items = page.json()
    assert len(items) == 2
    assert "data" not in items[0]
    rest = await db_client.get(URL, params={"limit": 2, "offset": 2}, headers=headers)
    assert len(rest.json()) == 1
    too_big = await db_client.get(URL, params={"limit": 1000}, headers=headers)
    assert too_big.status_code == 422


async def test_update_increments_the_version_and_stores_a_snapshot(
    db_client: AsyncClient, db_sessionmaker: async_sessionmaker[AsyncSession]
) -> None:
    headers = await make_user(db_client, "daniel")
    created = await _create(db_client, headers)
    changed = sheet()
    changed["combat"]["hp"]["current"] = 7
    response = await db_client.put(
        f"{URL}/{created['id']}",
        json={"base_version": 1, "name": "Сара II", "data": changed},
        headers=headers,
    )
    assert response.status_code == 200
    body = response.json()
    assert body["version"] == 2
    assert body["name"] == "Сара II"
    assert body["data"]["combat"]["hp"]["current"] == 7
    assert body["change_seq"] > created["change_seq"]
    async with db_sessionmaker() as session:
        versions = (
            await session.scalars(
                select(CharacterSnapshot.version)
                .where(CharacterSnapshot.character_id == uuid.UUID(created["id"]))
                .order_by(CharacterSnapshot.version)
            )
        ).all()
    assert list(versions) == [1, 2]


async def test_stale_base_version_returns_409_with_the_current_version(
    db_client: AsyncClient,
) -> None:
    headers = await make_user(db_client, "daniel")
    created = await _create(db_client, headers)
    ok = await db_client.put(
        f"{URL}/{created['id']}",
        json={"base_version": 1, "data": sheet()},
        headers=headers,
    )
    assert ok.status_code == 200
    stale = await db_client.put(
        f"{URL}/{created['id']}",
        json={"base_version": 1, "data": sheet()},
        headers=headers,
    )
    assert stale.status_code == 409
    error = stale.json()["error"]
    assert error["code"] == "version_conflict"
    assert error["details"]["version"] == 2
    future = await db_client.put(
        f"{URL}/{created['id']}",
        json={"base_version": 9, "data": sheet()},
        headers=headers,
    )
    assert future.status_code == 409


async def test_change_sequence_grows_with_every_write(
    db_client: AsyncClient,
) -> None:
    headers = await make_user(db_client, "daniel")
    first = await _create(db_client, headers)
    second = await _create(db_client, headers, name="Эдвин")
    updated = await db_client.put(
        f"{URL}/{first['id']}",
        json={"base_version": 1, "data": sheet()},
        headers=headers,
    )
    sequence = [
        first["change_seq"],
        second["change_seq"],
        updated.json()["change_seq"],
    ]
    assert sequence == sorted(sequence)
    assert len(set(sequence)) == 3


async def test_soft_delete_hides_the_character_and_bumps_the_sequence(
    db_client: AsyncClient, db_sessionmaker: async_sessionmaker[AsyncSession]
) -> None:
    headers = await make_user(db_client, "daniel")
    created = await _create(db_client, headers, client_key="sara")
    deleted = await db_client.delete(f"{URL}/{created['id']}", headers=headers)
    assert deleted.status_code == 204
    assert (await db_client.get(f"{URL}/{created['id']}", headers=headers)).status_code == 404
    assert (await db_client.get(URL, headers=headers)).json() == []
    again = await db_client.delete(f"{URL}/{created['id']}", headers=headers)
    assert again.status_code == 404
    async with db_sessionmaker() as session:
        row = await session.get(Character, uuid.UUID(created["id"]))
    assert row is not None
    assert row.deleted_at is not None
    assert row.version == 2
    assert row.change_seq > created["change_seq"]
    recreate = await db_client.post(
        URL,
        json={"name": "Сара", "client_key": "sara", "data": sheet()},
        headers=headers,
    )
    assert recreate.status_code == 409
    assert recreate.json()["error"]["code"] == "character_deleted"


async def test_invalid_documents_are_rejected(db_client: AsyncClient) -> None:
    headers = await make_user(db_client, "daniel")
    with_ui = await db_client.post(
        URL,
        json={"name": "A", "data": {**sheet(), "ui": {"turn": 1}}},
        headers=headers,
    )
    assert with_ui.status_code == 422
    huge = await db_client.post(
        URL,
        json={"name": "A", "data": {"blob": "x" * 300_000}},
        headers=headers,
    )
    assert huge.status_code == 422
    future = await db_client.post(
        URL,
        json={"name": "A", "schema_version": 99, "data": sheet()},
        headers=headers,
    )
    assert future.status_code == 422
    assert future.json()["error"]["code"] == "unsupported_schema_version"
    empty_name = await db_client.post(URL, json={"name": "", "data": sheet()}, headers=headers)
    assert empty_name.status_code == 422
    bad_id = await db_client.get(f"{URL}/not-a-uuid", headers=headers)
    assert bad_id.status_code == 422
