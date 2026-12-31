import tomllib
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[2]
REPO_ROOT = BACKEND_DIR.parent
WORKFLOW = REPO_ROOT / ".github" / "workflows" / "backend.yml"


def _dependencies() -> list[str]:
    data = tomllib.loads((BACKEND_DIR / "pyproject.toml").read_text(encoding="utf-8"))
    return [item.replace(" ", "").lower() for item in data["project"]["dependencies"]]


def test_celery_is_installed_with_the_redis_extra() -> None:
    assert any(item.startswith("celery[redis]") for item in _dependencies())


def test_redis_stays_a_direct_runtime_dependency() -> None:
    assert any(item.startswith("redis>") for item in _dependencies())


def test_the_image_job_loads_the_celery_application_with_the_redis_transport() -> None:
    text = WORKFLOW.read_text(encoding="utf-8")
    assert "name: backend / image" in text
    image = text[text.index("name: backend / image") :].split("name: backend / compose")[0]
    assert "import kombu.transport.redis" in image
    assert "app.tasks.celery_app" in image
