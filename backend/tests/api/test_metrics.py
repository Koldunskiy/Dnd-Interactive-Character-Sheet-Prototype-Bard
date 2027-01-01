import uuid

from httpx import AsyncClient
from prometheus_client.parser import text_string_to_metric_families
from pytest import MonkeyPatch, fixture

from app.api import health as health_module
from tests.api.test_sync import change, create_character, hp, new_user, push

METRICS = "/metrics"
REQUESTS = "aurelia_http_requests_total"
ERRORS = "aurelia_http_request_errors_total"
DURATION_COUNT = "aurelia_http_request_duration_seconds_count"
CONFLICTS = "aurelia_sync_conflicts_total"

Samples = dict[tuple[str, tuple[tuple[str, str], ...]], float]


@fixture(autouse=True)
def _no_live_sources(monkeypatch: MonkeyPatch) -> None:
    async def empty(session: object) -> object:
        from app.core.metrics import OperationalSnapshot

        return OperationalSnapshot()

    monkeypatch.setattr(health_module, "collect_snapshot", empty, raising=False)


def _samples(text: str) -> Samples:
    return {
        (sample.name, tuple(sorted(sample.labels.items()))): sample.value
        for family in text_string_to_metric_families(text)
        for sample in family.samples
    }


async def _read(client: AsyncClient) -> Samples:
    response = await client.get(METRICS)
    assert response.status_code == 200, response.text
    return _samples(response.text)


def _value(samples: Samples, name: str, **labels: str) -> float:
    return samples.get((name, tuple(sorted(labels.items()))), 0.0)


async def test_the_metrics_endpoint_serves_every_metric_family(client: AsyncClient) -> None:
    response = await client.get(METRICS)
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/plain")
    for name, kind in (
        ("aurelia_http_requests_total", "counter"),
        ("aurelia_http_request_errors_total", "counter"),
        ("aurelia_http_request_duration_seconds", "histogram"),
        ("aurelia_sync_conflicts_total", "counter"),
    ):
        assert f"# TYPE {name} {kind}" in response.text
    schema = (await client.get("/openapi.json")).json()
    assert METRICS not in schema["paths"]


async def test_a_request_is_counted_by_route_template_and_status(client: AsyncClient) -> None:
    before = await _read(client)
    assert (await client.get("/health")).status_code == 200
    after = await _read(client)
    labels = {"method": "GET", "route": "/health"}
    assert (
        _value(after, REQUESTS, status="200", **labels)
        - _value(before, REQUESTS, status="200", **labels)
        == 1
    )
    assert _value(after, DURATION_COUNT, **labels) - _value(before, DURATION_COUNT, **labels) == 1


async def test_unmatched_paths_share_one_route_label(client: AsyncClient) -> None:
    before = await _read(client)
    assert (await client.get("/nope-one")).status_code == 404
    assert (await client.get("/nope-two")).status_code == 404
    response = await client.get(METRICS)
    after = _samples(response.text)
    labels = {"method": "GET", "route": "unmatched", "status": "404"}
    assert _value(after, REQUESTS, **labels) - _value(before, REQUESTS, **labels) == 2
    assert "nope" not in response.text


async def test_server_errors_are_counted_as_errors(
    client: AsyncClient, monkeypatch: MonkeyPatch
) -> None:
    async def down() -> bool:
        return False

    monkeypatch.setattr(health_module, "check_database", down)
    monkeypatch.setattr(health_module, "check_redis", down)
    before = await _read(client)
    assert (await client.get("/health/ready")).status_code == 503
    after = await _read(client)
    labels = {"method": "GET", "route": "/health/ready"}
    assert _value(after, ERRORS, **labels) - _value(before, ERRORS, **labels) == 1
    assert (
        _value(after, REQUESTS, status="503", **labels)
        - _value(before, REQUESTS, status="503", **labels)
        == 1
    )


async def test_the_metrics_endpoint_is_not_counted(client: AsyncClient) -> None:
    await _read(client)
    await _read(client)
    response = await client.get(METRICS)
    assert response.status_code == 200
    assert 'route="/metrics"' not in response.text


async def test_a_conflict_is_counted_once_even_when_the_response_is_replayed(
    db_client: AsyncClient,
) -> None:
    headers, _ = await new_user(db_client, "daniel")
    hero = await create_character(db_client, headers)
    await push(db_client, headers, change(hero["id"], 1, hp(15)))
    before = await _read(db_client)
    key = str(uuid.uuid4())
    conflicting = change(hero["id"], 1, hp(5))
    first = await push(db_client, headers, conflicting, key=key)
    assert first.json()["results"][0]["status"] == "conflict"
    replay = await push(db_client, headers, conflicting, key=key)
    assert replay.headers["Idempotency-Replayed"] == "true"
    after = await _read(db_client)
    assert _value(after, CONFLICTS) - _value(before, CONFLICTS) == 1
