import re
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[2]
REPO_ROOT = BACKEND_DIR.parent
DOCKERFILE = BACKEND_DIR / "Dockerfile"
DEV_COMPOSE = REPO_ROOT / "docker-compose.yml"
PROD_COMPOSE = REPO_ROOT / "docker-compose.prod.yml"
CADDYFILE = REPO_ROOT / "deploy" / "Caddyfile"
WORKFLOW = REPO_ROOT / ".github" / "workflows" / "backend.yml"


def _read(path: Path) -> str:
    assert path.is_file(), f"{path.name} is missing"
    return path.read_text(encoding="utf-8")


def _api_block(path: Path) -> str:
    match = re.search(r"^  api:\n(.*?)(?=^  \w|^\w)", _read(path), flags=re.MULTILINE | re.DOTALL)
    assert match is not None, f"no api service in {path.name}"
    return match.group(1)


def test_the_image_prepares_the_multiprocess_metrics_directory() -> None:
    text = _read(DOCKERFILE)
    assert "AS runtime" in text
    runtime = text[text.index("AS runtime") :]
    assert "PROMETHEUS_MULTIPROC_DIR=/tmp/prometheus" in runtime
    assert "mkdir -p /tmp/prometheus" in runtime
    assert "chown app:app /tmp/prometheus" in runtime


def test_the_api_keeps_metrics_files_on_tmpfs_in_both_compose_files() -> None:
    for path in (DEV_COMPOSE, PROD_COMPOSE):
        assert "tmpfs:\n      - /tmp/prometheus:mode=1777\n" in _api_block(path), path.name


def test_the_proxy_does_not_publish_the_metrics_endpoint() -> None:
    text = _read(CADDYFILE)
    assert "handle /metrics*" in text
    assert "respond 404" in text
    assert text.index("handle /metrics*") < text.index("reverse_proxy api:8000")


def test_the_workflow_checks_the_metrics_endpoint() -> None:
    text = _read(WORKFLOW)
    assert "name: backend / compose" in text
    job = text[text.index("name: backend / compose") :]
    assert "http://127.0.0.1:8080/metrics" in job
    assert '= "404"' in job
    assert "docker compose exec -T api python" in job
    assert "aurelia_http_requests_total" in job
    assert "aurelia_sync_conflicts_total" in job
    assert "aurelia_queue_depth" in job
    assert "aurelia_dead_letter_jobs" in job
    assert "aurelia_metrics_source_up" in job
