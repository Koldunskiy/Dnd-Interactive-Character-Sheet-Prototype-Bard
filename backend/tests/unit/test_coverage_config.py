import tomllib
from pathlib import Path
from typing import Any

PYPROJECT = Path(__file__).resolve().parents[2] / "pyproject.toml"


def _coverage_run_settings() -> dict[str, Any]:
    data = tomllib.loads(PYPROJECT.read_text(encoding="utf-8"))
    settings: dict[str, Any] = data.get("tool", {}).get("coverage", {}).get("run", {})
    return settings


def test_coverage_traces_sqlalchemy_greenlets() -> None:
    assert "greenlet" in _coverage_run_settings().get("concurrency", [])


def test_coverage_keeps_tracing_threads() -> None:
    assert "thread" in _coverage_run_settings().get("concurrency", [])
