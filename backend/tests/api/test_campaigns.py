from httpx import AsyncClient

from tests.api.helpers import make_user, sheet

CAMPAIGNS = "/api/v1/campaigns"
CHARACTERS = "/api/v1/characters"


async def _campaign(
    client: AsyncClient, headers: dict[str, str], title: str = "Вечная ночь"
) -> str:
    response = await client.post(CAMPAIGNS, json={"title": title}, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()["id"]


async def _character(client: AsyncClient, headers: dict[str, str], name: str) -> str:
    response = await client.post(CHARACTERS, json={"name": name, "data": sheet()}, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()["id"]


async def test_creator_becomes_dm_and_sees_the_campaign(
    db_client: AsyncClient,
) -> None:
    dm = await make_user(db_client, "master")
    campaign_id = await _campaign(db_client, dm)
    listing = await db_client.get(CAMPAIGNS, headers=dm)
    assert listing.status_code == 200
    assert [(item["id"], item["role"]) for item in listing.json()] == [(campaign_id, "dm")]
    members = await db_client.get(f"{CAMPAIGNS}/{campaign_id}/members", headers=dm)
    assert [(m["username"], m["role"]) for m in members.json()] == [("master", "dm")]


async def test_requests_without_a_token_are_rejected(
    db_client: AsyncClient,
) -> None:
    assert (await db_client.get(CAMPAIGNS)).status_code == 401
    assert (await db_client.post(CAMPAIGNS, json={"title": "x"})).status_code == 401


async def test_outsiders_cannot_discover_a_campaign(db_client: AsyncClient) -> None:
    dm = await make_user(db_client, "master")
    outsider = await make_user(db_client, "stranger")
    campaign_id = await _campaign(db_client, dm)
    assert (await db_client.get(CAMPAIGNS, headers=outsider)).json() == []
    for path in ("members", "characters"):
        response = await db_client.get(f"{CAMPAIGNS}/{campaign_id}/{path}", headers=outsider)
        assert response.status_code == 404
    add = await db_client.post(
        f"{CAMPAIGNS}/{campaign_id}/members",
        json={"username": "stranger"},
        headers=outsider,
    )
    assert add.status_code == 404


async def test_only_the_dm_adds_members(db_client: AsyncClient) -> None:
    dm = await make_user(db_client, "master")
    player = await make_user(db_client, "mira")
    await make_user(db_client, "third")
    campaign_id = await _campaign(db_client, dm)
    url = f"{CAMPAIGNS}/{campaign_id}/members"
    added = await db_client.post(url, json={"username": "MIRA"}, headers=dm)
    assert added.status_code == 201
    assert added.json()["role"] == "player"
    duplicate = await db_client.post(url, json={"username": "mira"}, headers=dm)
    assert duplicate.status_code == 409
    assert duplicate.json()["error"]["code"] == "already_member"
    unknown = await db_client.post(url, json={"username": "nobody"}, headers=dm)
    assert unknown.status_code == 404
    by_player = await db_client.post(url, json={"username": "third"}, headers=player)
    assert by_player.status_code == 403
    visible = await db_client.get(url, headers=player)
    assert sorted(m["username"] for m in visible.json()) == ["master", "mira"]
    invalid_role = await db_client.post(url, json={"username": "third", "role": "king"}, headers=dm)
    assert invalid_role.status_code == 422


async def test_attaching_characters_is_idempotent_and_owner_only(
    db_client: AsyncClient,
) -> None:
    dm = await make_user(db_client, "master")
    player = await make_user(db_client, "mira")
    campaign_id = await _campaign(db_client, dm)
    await db_client.post(
        f"{CAMPAIGNS}/{campaign_id}/members",
        json={"username": "mira"},
        headers=dm,
    )
    hero = await _character(db_client, player, "Эдвин")
    url = f"{CAMPAIGNS}/{campaign_id}/characters"
    first = await db_client.post(url, json={"character_id": hero}, headers=player)
    second = await db_client.post(url, json={"character_id": hero}, headers=player)
    assert (first.status_code, second.status_code) == (201, 200)
    foreign = await db_client.post(url, json={"character_id": hero}, headers=dm)
    assert foreign.status_code == 404


async def test_dm_sees_all_attached_sheets_read_only_and_players_only_their_own(
    db_client: AsyncClient,
) -> None:
    dm = await make_user(db_client, "master")
    mira = await make_user(db_client, "mira")
    otto = await make_user(db_client, "otto")
    campaign_id = await _campaign(db_client, dm)
    for name in ("mira", "otto"):
        await db_client.post(
            f"{CAMPAIGNS}/{campaign_id}/members",
            json={"username": name},
            headers=dm,
        )
    mira_hero = await _character(db_client, mira, "Эдвин")
    otto_hero = await _character(db_client, otto, "Сара")
    url = f"{CAMPAIGNS}/{campaign_id}/characters"
    await db_client.post(url, json={"character_id": mira_hero}, headers=mira)
    await db_client.post(url, json={"character_id": otto_hero}, headers=otto)

    as_dm = await db_client.get(url, headers=dm)
    assert as_dm.status_code == 200
    names = sorted((item["owner_username"], item["character"]["name"]) for item in as_dm.json())
    assert names == [("mira", "Эдвин"), ("otto", "Сара")]
    assert as_dm.json()[0]["character"]["data"]["profile"]["id"] == "test-hero"

    as_mira = await db_client.get(url, headers=mira)
    assert [item["owner_username"] for item in as_mira.json()] == ["mira"]

    edit = await db_client.put(
        f"{CHARACTERS}/{mira_hero}",
        json={"base_version": 1, "data": sheet()},
        headers=dm,
    )
    assert edit.status_code == 404
    delete = await db_client.delete(f"{CHARACTERS}/{mira_hero}", headers=dm)
    assert delete.status_code == 404


async def test_deleted_characters_disappear_from_the_campaign(
    db_client: AsyncClient,
) -> None:
    dm = await make_user(db_client, "master")
    mira = await make_user(db_client, "mira")
    campaign_id = await _campaign(db_client, dm)
    await db_client.post(
        f"{CAMPAIGNS}/{campaign_id}/members",
        json={"username": "mira"},
        headers=dm,
    )
    hero = await _character(db_client, mira, "Эдвин")
    url = f"{CAMPAIGNS}/{campaign_id}/characters"
    await db_client.post(url, json={"character_id": hero}, headers=mira)
    await db_client.delete(f"{CHARACTERS}/{hero}", headers=mira)
    assert (await db_client.get(url, headers=dm)).json() == []


async def test_title_validation(db_client: AsyncClient) -> None:
    dm = await make_user(db_client, "master")
    assert (await db_client.post(CAMPAIGNS, json={"title": ""}, headers=dm)).status_code == 422
