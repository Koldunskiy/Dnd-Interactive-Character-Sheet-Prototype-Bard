from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[2]
REPO_ROOT = BACKEND_DIR.parent
PERF_DIR = BACKEND_DIR / "tests" / "perf"


def _exposition() -> str:
    from prometheus_client import CollectorRegistry, Histogram, generate_latest

    registry = CollectorRegistry()
    histogram = Histogram(
        "aurelia_http_request_duration_seconds",
        "HTTP request duration in seconds.",
        ["method", "route"],
        buckets=(0.005, 0.01, 0.025, 0.05, 0.1, 0.2, 0.5, 1.0),
        registry=registry,
    )
    fast = histogram.labels("GET", "/api/v1/characters/{character_id}")
    for _ in range(19):
        fast.observe(0.01)
    fast.observe(0.4)
    slow = histogram.labels("POST", "/api/v1/sync/push")
    for _ in range(10):
        slow.observe(0.3)
    return generate_latest(registry).decode()


def test_route_latency_reports_count_mean_and_a_p95_bucket_bound() -> None:
    from tests.perf.summarize_metrics import route_latency

    latency = route_latency(_exposition())

    read = latency[("GET", "/api/v1/characters/{character_id}")]
    assert read["count"] == 20
    assert round(read["mean_ms"], 1) == 29.5
    assert read["p95_le_ms"] == 10
    assert latency[("POST", "/api/v1/sync/push")]["p95_le_ms"] == 500


def test_the_table_lists_the_slowest_routes_first() -> None:
    from tests.perf.summarize_metrics import format_table, route_latency

    lines = format_table(route_latency(_exposition())).splitlines()

    assert lines[0].startswith("method")
    assert "/api/v1/sync/push" in lines[1]
    assert "/api/v1/characters/{character_id}" in lines[2]


def test_the_load_script_keeps_the_agreed_threshold_and_scenarios() -> None:
    text = (PERF_DIR / "load.js").read_text(encoding="utf-8")

    assert '"http_req_duration{scenario:read}": ["p(95)<200"]' in text
    for exec_name in ("readCharacter", "pullAll", "pushChange"):
        assert f'exec: "{exec_name}"' in text
    for function in ("readCharacter", "pullAll", "pushChange", "setup"):
        assert f"export function {function}(" in text
    assert "/api/v1/sync/push" in text
    assert "/api/v1/sync/pull" in text


def test_the_runner_and_the_results_directory_are_set_up() -> None:
    runner = (PERF_DIR / "run.ps1").read_text(encoding="utf-8")
    ignore = (PERF_DIR / ".gitignore").read_text(encoding="utf-8")

    assert "grafana/k6" in runner
    assert "--summary-export" in runner
    assert "/metrics" in runner
    assert "results/" in ignore


def test_the_performance_document_states_the_goal_and_the_measurement_status() -> None:
    text = (REPO_ROOT / "docs" / "performance.md").read_text(encoding="utf-8")

    assert "p95" in text
    assert "200 мс" in text
    for heading in ("## Как запустить", "## Результаты", "## Узкие места"):
        assert heading in text
