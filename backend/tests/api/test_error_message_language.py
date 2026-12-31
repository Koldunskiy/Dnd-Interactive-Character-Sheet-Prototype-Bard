import uuid

from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient, Response

from app.core.config import get_settings
from app.core.errors import install_error_handlers
from app.core.security import create_access_token
from tests.api.helpers import make_user, sheet
from tests.api.test_sync import PUSH, body_of, change, create_character, hp, new_user, push

CAMPAIGNS = "/api/v1/campaigns"
CHARACTERS = "/api/v1/characters"


def _message(response: Response) -> str:
    message = response.json()["error"]["message"]
    assert isinstance(message, str)
    return message


async def test_validation_errors_use_an_english_message(db_client: AsyncClient) -> None:
    response = await db_client.post(
        "/api/v1/auth/register", json={"username": "ab", "password": "short-secret"}
    )
    assert response.status_code == 422
    assert _message(response) == "Request validation failed"


async def test_unexpected_errors_use_an_english_message() -> None:
    application = FastAPI()
    install_error_handlers(application)

    @application.get("/boom")
    async def boom() -> None:
        raise RuntimeError("secret detail")

    transport = ASGITransport(app=application, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.get("/boom")
    assert response.status_code == 500
    assert response.json()["error"]["code"] == "internal_error"
    assert _message(response) == "Internal server error"
    assert "secret detail" not in response.text


async def test_the_body_limit_uses_an_english_message(db_client: AsyncClient) -> None:
    headers, _ = await new_user(db_client, "daniel")
    hero = await create_character(db_client, headers)
    huge = change(hero["id"], 1, {"op": "replace", "path": "/notes/text", "value": "x" * 1_200_000})
    response = await db_client.post(
        PUSH,
        json=body_of(huge),
        headers={**headers, "Idempotency-Key": str(uuid.uuid4())},
    )
    assert response.status_code == 413
    assert response.json()["error"]["code"] == "payload_too_large"
    assert _message(response) == "Request body is too large"


async def test_idempotency_header_errors_use_english_messages(db_client: AsyncClient) -> None:
    headers, _ = await new_user(db_client, "daniel")
    hero = await create_character(db_client, headers)
    payload = body_of(change(hero["id"], 1, hp(5)))
    missing = await db_client.post(PUSH, json=payload, headers=headers)
    malformed = await db_client.post(
        PUSH, json=payload, headers={**headers, "Idempotency-Key": "not-a-uuid"}
    )
    assert (missing.status_code, malformed.status_code) == (400, 400)
    assert _message(missing) == "Idempotency-Key header is required"
    assert _message(malformed) == "Idempotency-Key must be a UUID"


async def test_authentication_errors_use_english_messages(db_client: AsyncClient) -> None:
    missing = await db_client.get(CHARACTERS)
    assert missing.status_code == 401
    assert _message(missing) == "Authentication required"
    token, _ = create_access_token(uuid.uuid4(), get_settings())
    unknown = await db_client.get(CHARACTERS, headers={"Authorization": f"Bearer {token}"})
    assert unknown.status_code == 401
    assert _message(unknown) == "Invalid token"


async def test_campaign_errors_use_english_messages(db_client: AsyncClient) -> None:
    dm = await make_user(db_client, "master")
    player = await make_user(db_client, "mira")
    await make_user(db_client, "third")
    created = await db_client.post(CAMPAIGNS, json={"title": "Night"}, headers=dm)
    campaign_id = created.json()["id"]
    members = f"{CAMPAIGNS}/{campaign_id}/members"
    added = await db_client.post(members, json={"username": "mira"}, headers=dm)
    assert added.status_code == 201
    missing = await db_client.get(f"{CAMPAIGNS}/{uuid.uuid4()}/members", headers=dm)
    unknown = await db_client.post(members, json={"username": "nobody"}, headers=dm)
    duplicate = await db_client.post(members, json={"username": "mira"}, headers=dm)
    forbidden = await db_client.post(members, json={"username": "third"}, headers=player)
    foreign = await db_client.post(
        f"{CAMPAIGNS}/{campaign_id}/characters",
        json={"character_id": str(uuid.uuid4())},
        headers=dm,
    )
    assert [r.status_code for r in (missing, unknown, duplicate, forbidden, foreign)] == [
        404,
        404,
        409,
        403,
        404,
    ]
    assert _message(missing) == "Campaign not found"
    assert _message(unknown) == "User not found"
    assert _message(duplicate) == "User is already a member of the campaign"
    assert _message(forbidden) == "Only the DM can add members"
    assert _message(foreign) == "Character not found"


async def test_character_errors_use_english_messages(db_client: AsyncClient) -> None:
    owner = await make_user(db_client, "daniel")
    other = await make_user(db_client, "mira")
    created = (
        await db_client.post(
            CHARACTERS,
            json={"name": "A", "client_key": "sara", "data": sheet()},
            headers=owner,
        )
    ).json()
    url = f"{CHARACTERS}/{created['id']}"
    missing = await db_client.get(f"{CHARACTERS}/{uuid.uuid4()}", headers=owner)
    collision = await db_client.post(
        CHARACTERS, json={"id": created["id"], "name": "x", "data": sheet()}, headers=other
    )
    first = await db_client.put(url, json={"base_version": 1, "data": sheet()}, headers=owner)
    stale = await db_client.put(url, json={"base_version": 1, "data": sheet()}, headers=owner)
    unsupported = await db_client.post(
        CHARACTERS, json={"name": "A", "schema_version": 99, "data": sheet()}, headers=owner
    )
    await db_client.delete(url, headers=owner)
    recreate = await db_client.post(
        CHARACTERS, json={"name": "A", "client_key": "sara", "data": sheet()}, headers=owner
    )
    assert first.status_code == 200
    assert [r.status_code for r in (missing, collision, stale, unsupported, recreate)] == [
        404,
        409,
        409,
        422,
        409,
    ]
    assert _message(missing) == "Character not found"
    assert _message(collision) == "Character id is already taken"
    assert _message(stale) == "Version is outdated"
    assert _message(unsupported) == "Sheet schema version is not supported"
    assert _message(recreate) == "A character with this key was deleted"


async def test_sync_errors_use_english_messages(db_client: AsyncClient) -> None:
    headers, _ = await new_user(db_client, "daniel")
    hero = await create_character(db_client, headers)
    key = str(uuid.uuid4())
    first = await push(db_client, headers, change(hero["id"], 1, hp(7)), key=key)
    assert first.status_code == 200
    reused = await push(db_client, headers, change(hero["id"], 2, hp(6)), key=key)
    rejected = await push(
        db_client,
        headers,
        change(str(uuid.uuid4()), 1, hp(1)),
        change(hero["id"], 9, hp(1)),
    )
    await db_client.delete(f"{CHARACTERS}/{hero['id']}", headers=headers)
    deleted = await push(db_client, headers, change(hero["id"], 1, hp(1)))
    assert reused.status_code == 422
    assert _message(reused) == "Idempotency key was already used with a different request body"
    messages = [item["error"]["message"] for item in rejected.json()["results"]]
    assert messages == ["Character not found", "base_version is greater than the server version"]
    assert deleted.json()["results"][0]["error"]["message"] == "Character was deleted"
