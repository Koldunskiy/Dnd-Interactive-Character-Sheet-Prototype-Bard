import re
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[2]
REPO_ROOT = BACKEND_DIR.parent
DOCKERFILE = BACKEND_DIR / "Dockerfile"
COMPOSE = REPO_ROOT / "docker-compose.yml"
WORKFLOW = REPO_ROOT / ".github" / "workflows" / "backend.yml"


def _dockerfile() -> str:
    return DOCKERFILE.read_text(encoding="utf-8")


def _runtime(text: str) -> str:
    marker = "AS runtime"
    assert marker in text, "the Dockerfile has no runtime stage"
    return text[text.index(marker) :]


def test_the_image_is_built_in_two_named_stages() -> None:
    text = _dockerfile()
    stages = re.findall(r"^FROM .+ AS (\w+)$", text, flags=re.MULTILINE)
    assert stages == ["builder", "runtime"]
    assert len(re.findall(r"^FROM ", text, flags=re.MULTILINE)) == 2


def test_the_runtime_stage_copies_the_virtual_environment_without_dev_extras() -> None:
    text = _dockerfile()
    assert "COPY --from=builder /opt/venv /opt/venv" in _runtime(text)
    assert "[dev]" not in text
    assert "pip uninstall -y pip" in text


def test_the_runtime_stage_runs_as_an_unprivileged_user() -> None:
    runtime = _runtime(_dockerfile())
    assert "USER app" in runtime
    assert runtime.index("USER app") > runtime.index("adduser")


def test_the_runtime_stage_has_a_healthcheck_on_the_health_endpoint() -> None:
    runtime = _runtime(_dockerfile())
    assert "HEALTHCHECK" in runtime
    assert "/health" in runtime[runtime.index("HEALTHCHECK") :]


def test_the_server_is_configured_through_the_environment() -> None:
    runtime = _runtime(_dockerfile())
    assert "UVICORN_WORKERS=" in runtime
    assert "UVICORN_HOST=" in runtime
    assert "UVICORN_PORT=" in runtime
    assert 'CMD ["uvicorn", "app.main:app"]' in runtime
    assert "--workers" not in runtime


def test_the_runtime_stage_keeps_the_migration_files() -> None:
    runtime = _runtime(_dockerfile())
    assert "COPY alembic.ini ./" in runtime
    assert "COPY alembic ./alembic" in runtime


def test_compose_disables_the_image_healthcheck_for_the_celery_worker() -> None:
    text = COMPOSE.read_text(encoding="utf-8")
    match = re.search(r"^  worker:\n(.*?)(?=^  \w|^volumes:)", text, flags=re.MULTILINE | re.DOTALL)
    assert match is not None
    assert "healthcheck:\n      disable: true" in match.group(1)


def test_the_workflow_builds_the_image_and_checks_its_health() -> None:
    text = WORKFLOW.read_text(encoding="utf-8")
    assert "name: backend / image" in text
    image = text[text.index("name: backend / image") :]
    assert "docker build" in image
    assert "id -u" in image
    assert ".State.Health.Status" in image
    assert "/health" in image
