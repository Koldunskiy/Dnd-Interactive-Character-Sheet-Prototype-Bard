import pytest
from httpx import AsyncClient

from tests.api.helpers import make_user

CAMPAIGNS = "/api/v1/campaigns"
FULLWIDTH_MIRA = "\uff2d\uff29\uff32\uff21"


@pytest.mark.parametrize("name", ["MIRA", FULLWIDTH_MIRA, " mira "])
async def test_adding_a_member_normalizes_the_username(db_client: AsyncClient, name: str) -> None:
    dm = await make_user(db_client, "master")
    await make_user(db_client, "mira")
    created = await db_client.post(CAMPAIGNS, json={"title": "Night"}, headers=dm)
    campaign_id = created.json()["id"]
    response = await db_client.post(
        f"{CAMPAIGNS}/{campaign_id}/members", json={"username": name}, headers=dm
    )
    assert response.status_code == 201, response.text
    assert response.json()["username"] == "mira"
