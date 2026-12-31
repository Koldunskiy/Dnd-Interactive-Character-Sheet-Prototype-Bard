import pytest
from httpx import AsyncClient

from app.core.config import get_settings
from app.core.rate_limit import reset_rate_limits
from tests.api.helpers import PASSWORD, register

REGISTER = "/api/v1/auth/register"
LOGIN = "/api/v1/auth/login"
FULLWIDTH_DANIEL = "\uff24\uff21\uff2e\uff29\uff25\uff2c"
FULLWIDTH_ADMIN = "\uff21\uff24\uff2d\uff29\uff2e"


async def _login(client: AsyncClient, username: str):
    return await client.post(LOGIN, json={"username": username, "password": PASSWORD})


@pytest.mark.parametrize(
    "username",
    ["stra\u00dfe", "\u0130stanbul", FULLWIDTH_DANIEL, "daniel\u212a"],
)
async def test_registration_accepts_only_ascii_logins(
    db_client: AsyncClient, username: str
) -> None:
    response = await db_client.post(REGISTER, json={"username": username, "password": PASSWORD})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"


@pytest.mark.parametrize(
    ("registered", "attempt"),
    [
        ("daniel", "DANIEL"),
        ("daniel", FULLWIDTH_DANIEL),
        ("daniel", "  daniel  "),
        ("daniel", "\u3000daniel\u3000"),
        ("kevin", "\u212aevin"),
        ("sara", "\u017fara"),
        ("strasse", "stra\u00dfe"),
    ],
)
async def test_login_ignores_case_unicode_form_and_edge_spaces(
    db_client: AsyncClient, registered: str, attempt: str
) -> None:
    await register(db_client, registered)
    response = await _login(db_client, attempt)
    assert response.status_code == 200, response.text
    assert response.json()["expires_in"] == 900


@pytest.mark.parametrize(
    ("registered", "attempt"),
    [
        ("daniel", "dan iel"),
        ("daniel", "danie1"),
        ("daniel", "daniel\u0307"),
        ("iii", "\u0130\u0130\u0130"),
    ],
)
async def test_login_with_a_different_name_is_rejected(
    db_client: AsyncClient, registered: str, attempt: str
) -> None:
    await register(db_client, registered)
    response = await _login(db_client, attempt)
    assert response.status_code == 401
    assert response.json()["error"]["code"] == "invalid_credentials"


async def test_rate_limit_counts_all_forms_of_one_login_together(
    db_client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("AURELIA_AUTH_RATE_LIMIT_PER_MINUTE", "3")
    get_settings.cache_clear()
    reset_rate_limits()
    statuses = []
    for name in ("ADMIN", "admin", FULLWIDTH_ADMIN, " admin "):
        statuses.append((await _login(db_client, name)).status_code)
    assert statuses == [401, 401, 401, 429]
