from typing import Any

from httpx import AsyncClient

PASSWORD = "correct-horse-battery"
TEST_JWT_SECRET = "test-only-jwt-secret-with-at-least-32-bytes"


async def register(client: AsyncClient, username: str) -> None:
    response = await client.post(
        "/api/v1/auth/register", json={"username": username, "password": PASSWORD}
    )
    assert response.status_code == 201, response.text


async def login_headers(client: AsyncClient, username: str) -> dict[str, str]:
    response = await client.post(
        "/api/v1/auth/login", json={"username": username, "password": PASSWORD}
    )
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


async def make_user(client: AsyncClient, username: str) -> dict[str, str]:
    await register(client, username)
    return await login_headers(client, username)


def sheet(**extra: Any) -> dict[str, Any]:
    return {
        "profile": {"id": "test-hero", "level": 3},
        "combat": {"hp": {"current": 20, "max": 20}},
        **extra,
    }
