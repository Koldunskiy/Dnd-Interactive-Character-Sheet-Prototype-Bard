import uuid
from datetime import timedelta
from typing import Any

from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.clock import utcnow
from app.models.applied_op import AppliedOp
from app.models.character import Character
from app.models.idempotency import IdempotencyKey
from app.models.snapshot import CharacterSnapshot
from app.schemas.sync import SyncPushRequest
from app.services import sync as sync_service
from tests.api.helpers import PASSWORD, login_headers, sheet

PUSH = "/api/v1/sync/push"
PULL = "/api/v1/sync/pull"
CHARACTERS = "/api/v1/characters"
DEVICE = "6f0f4a52-1c34-4d8e-9d83-1f2e5b6a7c01"


async def new_user(client: AsyncClient, username: str) -> tuple[dict[str, str], uuid.UUID]:
    response = await client.post(
        "/api/v1/auth/register", json={"username": username, "password": PASSWORD}
    )
    assert response.status_code == 201, response.text
    return await login_headers(client, username), uuid.UUID(response.json()["id"])


async def create_character(client: AsyncClient, headers: dict[str, str], **extra: Any) -> dict:
    body = {"name": "Сара", "data": sheet(notes={"text": "start"}), **extra}
    response = await client.post(CHARACTERS, json=body, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


def hp(value: int) -> dict[str, Any]:
    return {"op": "replace", "path": "/combat/hp/current", "value": value}


def note(text: str) -> dict[str, Any]:
    return {"op": "replace", "path": "/notes/text", "value": text}


def change(character_id: str, base_version: int, *patch: dict[str, Any], op_id: str | None = None):
    return {
        "op_id": op_id or str(uuid.uuid4()),
        "character_id": character_id,
        "base_version": base_version,
        "patch": list(patch),
    }


def body_of(*changes: dict[str, Any]) -> dict[str, Any]:
    return {"device_id": DEVICE, "changes": list(changes)}


async def push(
    client: AsyncClient,
    headers: dict[str, str],
    *changes: dict[str, Any],
    key: str | None = None,
):
    return await client.post(
        PUSH,
        json=body_of(*changes),
        headers={**headers, "Idempotency-Key": key or str(uuid.uuid4())},
    )


async def test_authentication_and_the_idempotency_header_are_required(
    db_client: AsyncClient,
) -> None:
    headers, _ = await new_user(db_client, "daniel")
    hero = await create_character(db_client, headers)
    payload = body_of(change(hero["id"], 1, hp(5)))
    assert (await db_client.post(PUSH, json=payload)).status_code == 401
    missing = await db_client.post(PUSH, json=payload, headers=headers)
    assert missing.status_code == 400
    assert missing.json()["error"]["code"] == "validation_error"
    malformed = await db_client.post(
        PUSH, json=payload, headers={**headers, "Idempotency-Key": "not-a-uuid"}
    )
    assert malformed.status_code == 400
    assert (await db_client.get(PULL)).status_code == 401


async def test_a_change_is_applied_and_snapshotted(
    db_client: AsyncClient, db_sessionmaker: async_sessionmaker[AsyncSession]
) -> None:
    headers, _ = await new_user(db_client, "daniel")
    hero = await create_character(db_client, headers)
    response = await push(db_client, headers, change(hero["id"], 1, hp(7)))
    assert response.status_code == 200
    result = response.json()["results"][0]
    assert result["status"] == "applied"
    assert result["version"] == 2
    assert result["change_seq"] > hero["change_seq"]
    assert result["rebased"] is False
    stored = (await db_client.get(f"{CHARACTERS}/{hero['id']}", headers=headers)).json()
    assert stored["version"] == 2
    assert stored["data"]["combat"]["hp"]["current"] == 7
    async with db_sessionmaker() as session:
        versions = (
            await session.scalars(
                select(CharacterSnapshot.version)
                .where(CharacterSnapshot.character_id == uuid.UUID(hero["id"]))
                .order_by(CharacterSnapshot.version)
            )
        ).all()
    assert list(versions) == [1, 2]


async def test_the_same_key_and_body_replay_the_stored_response(db_client: AsyncClient) -> None:
    headers, _ = await new_user(db_client, "daniel")
    hero = await create_character(db_client, headers)
    key = str(uuid.uuid4())
    one = change(hero["id"], 1, hp(7))
    first = await push(db_client, headers, one, key=key)
    second = await push(db_client, headers, one, key=key)
    assert second.status_code == 200
    assert second.headers["Idempotency-Replayed"] == "true"
    assert "Idempotency-Replayed" not in first.headers
    assert second.json() == first.json()
    stored = (await db_client.get(f"{CHARACTERS}/{hero['id']}", headers=headers)).json()
    assert stored["version"] == 2


async def test_the_same_key_with_another_body_is_rejected(db_client: AsyncClient) -> None:
    headers, _ = await new_user(db_client, "daniel")
    hero = await create_character(db_client, headers)
    key = str(uuid.uuid4())
    assert (
        await push(db_client, headers, change(hero["id"], 1, hp(7)), key=key)
    ).status_code == 200
    other = await push(db_client, headers, change(hero["id"], 2, hp(6)), key=key)
    assert other.status_code == 422
    assert other.json()["error"]["code"] == "idempotency_key_reuse"


async def test_a_young_in_progress_key_gives_409_and_an_old_one_is_taken_over(
    db_client: AsyncClient, db_sessionmaker: async_sessionmaker[AsyncSession]
) -> None:
    headers, user_id = await new_user(db_client, "daniel")
    hero = await create_character(db_client, headers)
    one = change(hero["id"], 1, hp(7))
    digest = sync_service.request_hash(SyncPushRequest.model_validate(body_of(one)))
    young = str(uuid.uuid4())
    old = str(uuid.uuid4())
    async with db_sessionmaker() as session:
        session.add(
            IdempotencyKey(
                user_id=user_id,
                key=young,
                request_hash=digest,
                status="in_progress",
                created_at=utcnow(),
            )
        )
        session.add(
            IdempotencyKey(
                user_id=user_id,
                key=old,
                request_hash=digest,
                status="in_progress",
                created_at=utcnow() - timedelta(minutes=2),
            )
        )
        await session.commit()
    busy = await push(db_client, headers, one, key=young)
    assert busy.status_code == 409
    assert busy.json()["error"]["code"] == "in_progress"
    assert int(busy.headers["Retry-After"]) >= 1
    taken = await push(db_client, headers, one, key=old)
    assert taken.status_code == 200
    assert taken.json()["results"][0]["status"] == "applied"
    async with db_sessionmaker() as session:
        row = await session.get(IdempotencyKey, (user_id, old))
    assert row is not None
    assert row.status == "done"


async def test_a_lost_response_is_recovered_through_the_operation_id(
    db_client: AsyncClient,
) -> None:
    headers, _ = await new_user(db_client, "daniel")
    hero = await create_character(db_client, headers)
    one = change(hero["id"], 1, hp(7))
    first = await push(db_client, headers, one)
    again = await push(db_client, headers, one)
    result = again.json()["results"][0]
    assert result["status"] == "applied"
    assert result["replayed"] is True
    assert result["version"] == first.json()["results"][0]["version"] == 2
    stored = (await db_client.get(f"{CHARACTERS}/{hero['id']}", headers=headers)).json()
    assert stored["version"] == 2


async def test_a_crash_between_applying_and_saving_the_response_is_safe(
    db_client: AsyncClient, db_sessionmaker: async_sessionmaker[AsyncSession]
) -> None:
    headers, user_id = await new_user(db_client, "daniel")
    hero = await create_character(db_client, headers)
    one = change(hero["id"], 1, hp(7))
    key = str(uuid.uuid4())
    assert (await push(db_client, headers, one, key=key)).status_code == 200
    async with db_sessionmaker() as session:
        await session.execute(
            update(IdempotencyKey)
            .where(IdempotencyKey.user_id == user_id, IdempotencyKey.key == key)
            .values(status="in_progress", response=None, created_at=utcnow() - timedelta(minutes=5))
        )
        await session.commit()
    retry = await push(db_client, headers, one, key=key)
    assert retry.status_code == 200
    result = retry.json()["results"][0]
    assert result["status"] == "applied"
    assert result["replayed"] is True
    stored = (await db_client.get(f"{CHARACTERS}/{hero['id']}", headers=headers)).json()
    assert stored["version"] == 2


async def test_a_critical_field_edited_on_both_sides_is_a_conflict(db_client: AsyncClient) -> None:
    headers, _ = await new_user(db_client, "daniel")
    hero = await create_character(db_client, headers)
    await push(db_client, headers, change(hero["id"], 1, hp(15)))
    response = await push(db_client, headers, change(hero["id"], 1, hp(5)))
    result = response.json()["results"][0]
    assert result["status"] == "conflict"
    assert result["version"] == 2
    assert result["conflicts"] == [{"path": "/combat/hp/current", "server_value": 15}]
    stored = (await db_client.get(f"{CHARACTERS}/{hero['id']}", headers=headers)).json()
    assert stored["version"] == 2
    assert stored["data"]["combat"]["hp"]["current"] == 15


async def test_independent_fields_are_merged(db_client: AsyncClient) -> None:
    headers, _ = await new_user(db_client, "daniel")
    hero = await create_character(db_client, headers)
    await push(db_client, headers, change(hero["id"], 1, hp(15)))
    response = await push(db_client, headers, change(hero["id"], 1, note("merged")))
    result = response.json()["results"][0]
    assert (result["status"], result["rebased"], result["version"]) == ("applied", True, 3)
    stored = (await db_client.get(f"{CHARACTERS}/{hero['id']}", headers=headers)).json()
    assert stored["data"]["combat"]["hp"]["current"] == 15
    assert stored["data"]["notes"]["text"] == "merged"


async def test_a_non_critical_field_edited_on_both_sides_takes_the_last_write(
    db_client: AsyncClient,
) -> None:
    headers, _ = await new_user(db_client, "daniel")
    hero = await create_character(db_client, headers)
    await push(db_client, headers, change(hero["id"], 1, note("first")))
    response = await push(db_client, headers, change(hero["id"], 1, note("second")))
    result = response.json()["results"][0]
    assert (result["status"], result["rebased"]) == ("applied", True)
    stored = (await db_client.get(f"{CHARACTERS}/{hero['id']}", headers=headers)).json()
    assert stored["data"]["notes"]["text"] == "second"


async def test_ordered_changes_of_one_character_in_a_batch(db_client: AsyncClient) -> None:
    headers, _ = await new_user(db_client, "daniel")
    hero = await create_character(db_client, headers)
    response = await push(
        db_client, headers, change(hero["id"], 1, hp(9)), change(hero["id"], 2, hp(8))
    )
    results = response.json()["results"]
    assert [item["status"] for item in results] == ["applied", "applied"]
    assert [item["version"] for item in results] == [2, 3]


async def test_a_bad_change_does_not_stop_the_rest_of_the_batch(db_client: AsyncClient) -> None:
    headers, _ = await new_user(db_client, "daniel")
    other_headers, _ = await new_user(db_client, "mira")
    mine = await create_character(db_client, headers)
    foreign = await create_character(db_client, other_headers)
    bad_path = {"op": "replace", "path": "/missing/value", "value": 1}
    ui_path = {"op": "replace", "path": "/ui/panel", "value": 1}
    response = await push(
        db_client,
        headers,
        change(foreign["id"], 1, hp(1)),
        change(str(uuid.uuid4()), 1, hp(1)),
        change(mine["id"], 1, bad_path),
        change(mine["id"], 1, ui_path),
        change(mine["id"], 9, hp(1)),
        change(mine["id"], 1, hp(3)),
    )
    results = response.json()["results"]
    assert [item["status"] for item in results] == [
        "rejected",
        "rejected",
        "rejected",
        "rejected",
        "rejected",
        "applied",
    ]
    assert [item["error"]["code"] for item in results[:5]] == [
        "not_found",
        "not_found",
        "invalid_patch",
        "invalid_patch",
        "invalid_base_version",
    ]
    assert results[5]["version"] == 2


async def test_a_deleted_character_rejects_changes_and_shows_up_as_a_tombstone(
    db_client: AsyncClient,
) -> None:
    headers, _ = await new_user(db_client, "daniel")
    hero = await create_character(db_client, headers)
    await db_client.delete(f"{CHARACTERS}/{hero['id']}", headers=headers)
    result = (await push(db_client, headers, change(hero["id"], 1, hp(1)))).json()["results"][0]
    assert result["status"] == "rejected"
    assert result["error"]["code"] == "character_deleted"
    pulled = (await db_client.get(PULL, headers=headers)).json()
    assert [(item["id"], item["deleted"], item["data"]) for item in pulled["items"]] == [
        (hero["id"], True, None)
    ]


async def test_request_limits_are_enforced(db_client: AsyncClient) -> None:
    headers, _ = await new_user(db_client, "daniel")
    hero = await create_character(db_client, headers)
    key = {"Idempotency-Key": str(uuid.uuid4())}
    empty = await db_client.post(PUSH, json=body_of(), headers={**headers, **key})
    assert empty.status_code == 422
    too_many = await db_client.post(
        PUSH,
        json=body_of(*[change(hero["id"], 1, hp(1)) for _ in range(101)]),
        headers={**headers, **key},
    )
    assert too_many.status_code == 422
    long_patch = change(hero["id"], 1, *[hp(1) for _ in range(201)])
    assert (
        await db_client.post(PUSH, json=body_of(long_patch), headers={**headers, **key})
    ).status_code == 422
    unknown_op = change(hero["id"], 1, {"op": "move", "path": "/a", "value": 1})
    assert (
        await db_client.post(PUSH, json=body_of(unknown_op), headers={**headers, **key})
    ).status_code == 422
    huge = change(hero["id"], 1, {"op": "replace", "path": "/notes/text", "value": "x" * 1_200_000})
    too_large = await db_client.post(PUSH, json=body_of(huge), headers={**headers, **key})
    assert too_large.status_code == 413
    assert too_large.json()["error"]["code"] == "payload_too_large"


async def test_pull_returns_only_own_characters_in_sequence_order(db_client: AsyncClient) -> None:
    headers, _ = await new_user(db_client, "daniel")
    other_headers, _ = await new_user(db_client, "mira")
    first = await create_character(db_client, headers, client_key="a")
    second = await create_character(db_client, headers, client_key="b")
    await create_character(db_client, other_headers)
    page = (await db_client.get(PULL, headers=headers)).json()
    assert [item["id"] for item in page["items"]] == [first["id"], second["id"]]
    assert page["items"][0]["client_key"] == "a"
    assert page["items"][0]["data"]["profile"]["id"] == "test-hero"
    assert page["has_more"] is False
    assert page["next_cursor"] == 0
    assert (await db_client.get(PULL, params={"limit": 10}, headers=headers)).status_code == 422


async def test_pull_pages_forward_with_an_exact_cursor_and_keeps_the_overlap_on_the_last_page(
    db_client: AsyncClient, db_sessionmaker: async_sessionmaker[AsyncSession]
) -> None:
    headers, user_id = await new_user(db_client, "daniel")
    async with db_sessionmaker() as session:
        for sequence in range(1, 102):
            session.add(
                Character(
                    id=uuid.uuid4(),
                    owner_id=user_id,
                    name=f"n{sequence}",
                    schema_version=1,
                    data=sheet(),
                    version=1,
                    change_seq=sequence,
                    updated_at=utcnow(),
                )
            )
        await session.commit()
    first = (await db_client.get(PULL, params={"limit": 100}, headers=headers)).json()
    assert len(first["items"]) == 100
    assert first["has_more"] is True
    assert first["next_cursor"] == 100
    second = (
        await db_client.get(PULL, params={"cursor": 100, "limit": 100}, headers=headers)
    ).json()
    assert [item["change_seq"] for item in second["items"]] == [101]
    assert second["has_more"] is False
    assert second["next_cursor"] == 100
    whole = (await db_client.get(PULL, params={"limit": 500}, headers=headers)).json()
    assert len(whole["items"]) == 101
    assert whole["has_more"] is False
    assert whole["next_cursor"] == 51


async def test_expired_operation_records_and_keys_are_purged(
    db_client: AsyncClient, db_sessionmaker: async_sessionmaker[AsyncSession]
) -> None:
    headers, user_id = await new_user(db_client, "daniel")
    hero = await create_character(db_client, headers)
    await push(db_client, headers, change(hero["id"], 1, hp(3)))
    old = utcnow() - timedelta(hours=30)
    async with db_sessionmaker() as session:
        session.add(
            AppliedOp(
                op_id=uuid.uuid4(), character_id=uuid.UUID(hero["id"]), version=1, created_at=old
            )
        )
        session.add(
            IdempotencyKey(
                user_id=user_id,
                key="old-key",
                request_hash="0" * 64,
                status="done",
                response={"results": []},
                created_at=old,
            )
        )
        await session.commit()
        counts = await sync_service.purge_expired(session)
    assert counts == {"applied_ops": 1, "idempotency_keys": 1}
    async with db_sessionmaker() as session:
        assert len((await session.scalars(select(AppliedOp))).all()) == 1
        assert len((await session.scalars(select(IdempotencyKey))).all()) == 1
