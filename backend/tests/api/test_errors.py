from httpx import AsyncClient


async def test_unknown_route_uses_the_error_format_and_request_id(db_client: AsyncClient) -> None:
    response = await db_client.get("/api/v1/does-not-exist", headers={"X-Request-ID": "trace-1"})
    assert response.status_code == 404
    body = response.json()
    assert body["error"]["code"] == "not_found"
    assert body["error"]["request_id"] == "trace-1"
    assert response.headers["X-Request-ID"] == "trace-1"


async def test_invalid_request_id_is_replaced(db_client: AsyncClient) -> None:
    response = await db_client.get("/health", headers={"X-Request-ID": "bad id with spaces"})
    generated = response.headers["X-Request-ID"]
    assert generated != "bad id with spaces"
    assert 8 <= len(generated) <= 64


async def test_request_id_is_generated_when_absent(db_client: AsyncClient) -> None:
    first = await db_client.get("/health")
    second = await db_client.get("/health")
    assert first.headers["X-Request-ID"] != second.headers["X-Request-ID"]


async def test_validation_errors_do_not_echo_secrets(db_client: AsyncClient) -> None:
    response = await db_client.post(
        "/api/v1/auth/register", json={"username": "ab", "password": "short-secret"}
    )
    assert response.status_code == 422
    body = response.json()
    assert body["error"]["code"] == "validation_error"
    assert isinstance(body["error"]["details"]["errors"], list)
    assert "short-secret" not in response.text
    assert body["error"]["request_id"] == response.headers["X-Request-ID"]


async def test_method_not_allowed_uses_the_error_format(db_client: AsyncClient) -> None:
    response = await db_client.get("/api/v1/auth/login")
    assert response.status_code == 405
    assert response.json()["error"]["code"] == "method_not_allowed"
