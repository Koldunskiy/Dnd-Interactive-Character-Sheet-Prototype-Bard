import re
from pathlib import Path

import pytest

from app.core.config import Settings

BACKEND_DIR = Path(__file__).resolve().parents[2]
REPO_ROOT = BACKEND_DIR.parent
PREFIX = "AURELIA_"


def _setting_names() -> set[str]:
    return {f"{PREFIX}{name.upper()}" for name in Settings.model_fields}


def test_env_example_uses_only_known_prefixed_settings() -> None:
    text = (BACKEND_DIR / ".env.example").read_text(encoding="utf-8")
    keys = re.findall(r"^([A-Z_]+)=", text, flags=re.MULTILINE)
    assert keys
    assert set(keys) <= _setting_names()


def test_env_example_loads_into_settings() -> None:
    settings = Settings(_env_file=BACKEND_DIR / ".env.example")
    assert settings.environment == "dev"
    assert settings.cors_origins == ["http://127.0.0.1:4173"]
    assert settings.database_url.startswith("postgresql+asyncpg://")


def test_compose_passes_prefixed_settings_to_the_api() -> None:
    text = (REPO_ROOT / "docker-compose.yml").read_text(encoding="utf-8")
    keys = set(re.findall(r"^\s+(AURELIA_[A-Z_]+):", text, flags=re.MULTILINE))
    assert {"AURELIA_DATABASE_URL", "AURELIA_REDIS_URL"} <= keys
    assert keys <= _setting_names()
    assert not re.search(r"^\s+(DATABASE_URL|REDIS_URL):", text, flags=re.MULTILINE)
    assert "env_file" not in text


def test_compose_allows_the_local_frontend_origin(monkeypatch: pytest.MonkeyPatch) -> None:
    text = (REPO_ROOT / "docker-compose.yml").read_text(encoding="utf-8")
    match = re.search(r"^\s+AURELIA_CORS_ORIGINS:\s*'(.+)'\s*$", text, flags=re.MULTILINE)
    assert match is not None
    monkeypatch.setenv("AURELIA_CORS_ORIGINS", match.group(1))
    assert Settings(_env_file=None).cors_origins == ["http://127.0.0.1:4173"]


def test_compose_runs_a_celery_worker_with_beat() -> None:
    text = (REPO_ROOT / "docker-compose.yml").read_text(encoding="utf-8")
    match = re.search(r"^  worker:\n(.*?)(?=^  \w|^volumes:)", text, flags=re.MULTILINE | re.DOTALL)
    assert match is not None
    block = match.group(1)
    assert "build: ./backend" in block
    assert "app.tasks.celery_app:celery_app" in block
    assert '"-B"' in block
    assert "AURELIA_DATABASE_URL" in block
    assert "AURELIA_REDIS_URL" in block
    assert "postgres:" in block
    assert "redis:" in block
    assert "ports:" not in block
