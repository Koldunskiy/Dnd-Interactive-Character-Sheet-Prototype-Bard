import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.middleware.cors import CORSMiddleware

from app.api.auth import router as auth_router
from app.api.health import router as health_router
from app.core.config import get_settings
from app.core.errors import (
    AppError,
    app_error_handler,
    error_response,
    http_error_handler,
    validation_handler,
)
from app.core.logging import JsonFormatter, RequestContextMiddleware
from app.db.session import dispose_engine


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    yield
    await dispose_engine()


def create_app() -> FastAPI:
    application = FastAPI(title="Aurelia API", version="0.1.0", lifespan=lifespan)
    settings = get_settings()
    application.add_middleware(RequestContextMiddleware)
    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["X-Request-ID"],
    )
    application.add_exception_handler(AppError, app_error_handler)
    application.add_exception_handler(RequestValidationError, validation_handler)
    application.add_exception_handler(StarletteHTTPException, http_error_handler)

    @application.exception_handler(Exception)
    async def internal_error_handler(request: Request, _: Exception) -> JSONResponse:
        return error_response(
            request,
            500,
            "internal_error",
            "Internal server error",
        )

    handler = logging.StreamHandler()
    handler.setFormatter(JsonFormatter())
    root = logging.getLogger()
    root.setLevel(settings.log_level)
    if not any(isinstance(existing.formatter, JsonFormatter) for existing in root.handlers):
        root.addHandler(handler)

    application.include_router(health_router)
    application.include_router(auth_router, prefix="/api/v1")
    return application


app = create_app()
