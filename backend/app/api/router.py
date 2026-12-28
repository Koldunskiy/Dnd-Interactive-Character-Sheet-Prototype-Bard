import importlib
import pkgutil

from fastapi import APIRouter
from fastapi.routing import APIRoute

import app.api as api_package

EXCLUDED_MODULES = frozenset({"router", "health"})


def build_api_router() -> APIRouter:
    api_router = APIRouter(prefix="/api/v1")
    for module_info in sorted(pkgutil.iter_modules(api_package.__path__), key=lambda m: m.name):
        if module_info.name in EXCLUDED_MODULES:
            continue
        module = importlib.import_module(f"app.api.{module_info.name}")
        module_router = getattr(module, "router", None)
        if isinstance(module_router, APIRouter):
            for route in module_router.routes:
                if isinstance(route, APIRoute):
                    route.path = f"/api/v1{route.path}"
                    route.path_format = route.path
                    api_router.routes.append(route)
    return api_router
