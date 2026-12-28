from pathlib import Path

import pytest
from fastapi import APIRouter

import app.api as api_package
from app.api.router import build_api_router


def test_empty_api_package_gives_a_prefixed_router() -> None:
    router = build_api_router()
    assert router.prefix == "/api/v1"


def test_modules_with_a_router_are_included(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    (tmp_path / "demo_probe.py").write_text(
        "from fastapi import APIRouter\n"
        "router = APIRouter()\n"
        "@router.get('/demo-probe')\n"
        "async def probe() -> dict[str, str]:\n"
        "    return {'ok': 'yes'}\n",
        encoding="utf-8",
    )
    (tmp_path / "no_router.py").write_text("value = 1\n", encoding="utf-8")
    monkeypatch.setattr(api_package, "__path__", [*api_package.__path__, str(tmp_path)])
    router = build_api_router()
    paths = {getattr(route, "path", None) for route in router.routes}
    assert "/api/v1/demo-probe" in paths
    assert isinstance(router, APIRouter)
