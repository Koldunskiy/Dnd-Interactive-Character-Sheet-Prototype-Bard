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
                    api_router.add_api_route(
                        route.path,
                        route.endpoint,
                        methods=route.methods,
                        name=route.name,
                        dependencies=route.dependencies,
                        response_model=route.response_model,
                        response_model_exclude=route.response_model_exclude,
                        response_model_exclude_unset=route.response_model_exclude_unset,
                        response_model_exclude_defaults=route.response_model_exclude_defaults,
                        response_model_exclude_none=route.response_model_exclude_none,
                        response_model_by_alias=route.response_model_by_alias,
                        status_code=route.status_code,
                        tags=route.tags,
                        include_in_schema=route.include_in_schema,
                        response_class=route.response_class,
                    )
    return api_router
