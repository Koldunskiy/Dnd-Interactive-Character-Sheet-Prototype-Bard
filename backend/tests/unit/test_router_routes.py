from fastapi import FastAPI

from app.api.router import build_api_router
from app.main import create_app


def _openapi_paths(application: FastAPI) -> list[str]:
    schema = application.openapi()
    return sorted(
        f"{method.upper()} {path}"
        for path, operations in schema["paths"].items()
        for method in operations
    )


def _mounted_router_paths() -> list[str]:
    application = FastAPI()
    application.include_router(build_api_router())
    return _openapi_paths(application)


def test_repeated_builds_do_not_stack_the_prefix() -> None:
    first = _mounted_router_paths()
    second = _mounted_router_paths()
    assert first == second
    assert first
    assert all("/api/v1/api/v1" not in path for path in first)


def test_every_feature_router_is_mounted_exactly_once() -> None:
    paths = _openapi_paths(create_app())
    for expected in (
        "POST /api/v1/auth/login",
        "POST /api/v1/characters",
        "POST /api/v1/campaigns",
        "POST /api/v1/sync/push",
        "GET /api/v1/sync/pull",
    ):
        assert paths.count(expected) == 1, expected


def test_two_apps_have_identical_routes() -> None:
    assert _openapi_paths(create_app()) == _openapi_paths(create_app())
