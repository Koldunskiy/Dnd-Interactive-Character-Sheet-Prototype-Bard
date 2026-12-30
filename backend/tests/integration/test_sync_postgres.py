import asyncio
import uuid

from httpx import AsyncClient
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.clock import utcnow
from app.models.applied_op import AppliedOp
from app.models.character import Character
from app.services.sequences import next_change_seq
from app.services.sync_rules import OVERLAP
from tests.api.helpers import PASSWORD, login_headers, sheet
from tests.api.test_sync import CHARACTERS, PULL, change, hp, note, push

REGISTER = "/api/v1/auth/register"


async def _hero(client: AsyncClient):
    registered = await client.post(REGISTER, json={"username": "daniel", "password": PASSWORD})
    assert registered.status_code == 201, registered.text
    headers = await login_headers(client, "daniel")
    created = await client.post(
        CHARACTERS, json={"name": "Сара", "data": sheet(notes={"text": "start"})}, headers=headers
    )
    assert created.status_code == 201, created.text
    return headers, created.json()


async def _version(client: AsyncClient, headers: dict[str, str], hero_id: str) -> dict:
    return (await client.get(f"{CHARACTERS}/{hero_id}", headers=headers)).json()


async def test_change_sequence_comes_from_the_database_sequence(
    pg_client: AsyncClient, pg_sessionmaker: async_sessionmaker[AsyncSession]
) -> None:
    headers, _ = await _hero(pg_client)
    responses = await asyncio.gather(
        *[
            pg_client.post(CHARACTERS, json={"name": f"n{i}", "data": sheet()}, headers=headers)
            for i in range(20)
        ]
    )
    sequences = [item.json()["change_seq"] for item in responses]
    assert len(set(sequences)) == 20
    async with pg_sessionmaker() as session:
        last = (
            await session.execute(text("SELECT last_value FROM characters_change_seq"))
        ).scalar_one()
    assert last >= max(sequences)


async def test_the_same_key_sent_twice_at_once_applies_the_change_once(
    pg_client: AsyncClient,
) -> None:
    headers, hero = await _hero(pg_client)
    one = change(hero["id"], 1, hp(7))
    key = str(uuid.uuid4())
    responses = await asyncio.gather(*[push(pg_client, headers, one, key=key) for _ in range(3)])
    statuses = sorted(item.status_code for item in responses)
    assert statuses[0] == 200
    assert set(statuses) <= {200, 409}
    assert (await _version(pg_client, headers, hero["id"]))["version"] == 2


async def test_the_same_operation_under_different_keys_is_applied_once(
    pg_client: AsyncClient, pg_sessionmaker: async_sessionmaker[AsyncSession]
) -> None:
    headers, hero = await _hero(pg_client)
    one = change(hero["id"], 1, hp(7))
    responses = await asyncio.gather(*[push(pg_client, headers, one) for _ in range(5)])
    assert all(item.status_code == 200 for item in responses)
    assert all(item.json()["results"][0]["status"] == "applied" for item in responses)
    assert (await _version(pg_client, headers, hero["id"]))["version"] == 2
    async with pg_sessionmaker() as session:
        count = (await session.execute(select(func.count()).select_from(AppliedOp))).scalar_one()
    assert count == 1


async def test_independent_edits_from_two_devices_are_both_kept(pg_client: AsyncClient) -> None:
    headers, hero = await _hero(pg_client)
    responses = await asyncio.gather(
        push(pg_client, headers, change(hero["id"], 1, hp(15))),
        push(pg_client, headers, change(hero["id"], 1, note("device two"))),
    )
    assert [item.json()["results"][0]["status"] for item in responses] == ["applied", "applied"]
    stored = await _version(pg_client, headers, hero["id"])
    assert stored["version"] == 3
    assert stored["data"]["combat"]["hp"]["current"] == 15
    assert stored["data"]["notes"]["text"] == "device two"


async def test_the_same_critical_field_from_two_devices_gives_one_conflict(
    pg_client: AsyncClient,
) -> None:
    headers, hero = await _hero(pg_client)
    responses = await asyncio.gather(
        push(pg_client, headers, change(hero["id"], 1, hp(15))),
        push(pg_client, headers, change(hero["id"], 1, hp(5))),
    )
    statuses = sorted(item.json()["results"][0]["status"] for item in responses)
    assert statuses == ["applied", "conflict"]
    assert (await _version(pg_client, headers, hero["id"]))["version"] == 2


async def test_migrations_create_the_sequence_and_the_json_columns(
    pg_sessionmaker: async_sessionmaker[AsyncSession],
) -> None:
    async with pg_sessionmaker() as session:
        sequence = (
            await session.execute(
                text("SELECT count(*) FROM pg_class WHERE relname = 'characters_change_seq'")
            )
        ).scalar_one()
        column = (
            await session.execute(
                text(
                    "SELECT data_type FROM information_schema.columns "
                    "WHERE table_name = 'characters' AND column_name = 'data'"
                )
            )
        ).scalar_one()
    assert sequence == 1
    assert column == "jsonb"


async def test_a_record_committed_late_is_returned_by_the_overlapping_cursor(
    pg_client: AsyncClient, pg_sessionmaker: async_sessionmaker[AsyncSession]
) -> None:
    registered = await pg_client.post(REGISTER, json={"username": "daniel", "password": PASSWORD})
    assert registered.status_code == 201, registered.text
    owner_id = uuid.UUID(registered.json()["id"])
    headers = await login_headers(pg_client, "daniel")
    async with pg_sessionmaker() as session:
        await session.execute(text("SELECT setval('characters_change_seq', 1000)"))
        await session.commit()

    late_id = uuid.uuid4()
    async with pg_sessionmaker() as slow:
        late_seq = await next_change_seq(slow)
        slow.add(
            Character(
                id=late_id,
                owner_id=owner_id,
                name="late",
                schema_version=1,
                data=sheet(),
                version=1,
                change_seq=late_seq,
                updated_at=utcnow(),
            )
        )
        await slow.flush()

        created = await pg_client.post(
            CHARACTERS, json={"name": "early", "data": sheet()}, headers=headers
        )
        assert created.status_code == 201, created.text
        early_seq = created.json()["change_seq"]
        assert early_seq > late_seq

        first = (await pg_client.get(PULL, headers=headers)).json()
        assert [item["name"] for item in first["items"]] == ["early"]
        assert first["next_cursor"] == early_seq - OVERLAP
        assert late_seq > first["next_cursor"]

        await slow.commit()

    second = (
        await pg_client.get(PULL, params={"cursor": first["next_cursor"]}, headers=headers)
    ).json()
    assert [item["name"] for item in second["items"]] == ["late", "early"]
    assert str(late_id) in {item["id"] for item in second["items"]}
