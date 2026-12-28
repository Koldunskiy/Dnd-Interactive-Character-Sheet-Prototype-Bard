import pytest
from httpx import AsyncClient

from app.api import health as health_module


async def test_health_reports_ok(client: AsyncClient) -> None:
    response = await client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def _fake(result: bool):  # type: ignore[no-untyped-def]
    async def check() -> bool:
        return result

    return check


async def test_ready_when_database_and_redis_are_up(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(health_module, "check_database", _fake(True))
    monkeypatch.setattr(health_module, "check_redis", _fake(True))
    response = await client.get("/health/ready")
    assert response.status_code == 200
    assert response.json() == {"status": "ready", "database": "ok", "redis": "ok"}


@pytest.mark.parametrize(
    ("database_ok", "redis_ok", "down"),
    [(False, True, "database"), (True, False, "redis"), (False, False, "database")],
)
async def test_not_ready_when_a_dependency_is_down(
    client: AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
    database_ok: bool,
    redis_ok: bool,
    down: str,
) -> None:
    monkeypatch.setattr(health_module, "check_database", _fake(database_ok))
    monkeypatch.setattr(health_module, "check_redis", _fake(redis_ok))
    response = await client.get("/health/ready")
    assert response.status_code == 503
    body = response.json()
    assert body["status"] == "unavailable"
    assert body[down] == "down"
