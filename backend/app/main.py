from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.health import router as health_router
from app.api.router import build_api_router
from app.core.body_limit import BodySizeLimitMiddleware
from app.core.config import get_settings
from app.core.errors import install_error_handlers
from app.core.logging import RequestContextMiddleware, configure_logging
from app.db.session import dispose_engine

SYNC_PUSH_PATH = "/api/v1/sync/push"
SYNC_PUSH_LIMIT_BYTES = 1_048_576


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    yield
    await dispose_engine()


def create_app() -> FastAPI:
    settings = get_settings()
    configure_logging(settings.log_level)
    application = FastAPI(title="Aurelia API", version="0.1.0", lifespan=lifespan)
    install_error_handlers(application)
    application.add_middleware(
        BodySizeLimitMiddleware, limits={SYNC_PUSH_PATH: SYNC_PUSH_LIMIT_BYTES}
    )
    application.add_middleware(RequestContextMiddleware)
    if settings.cors_origins:
        application.add_middleware(
            CORSMiddleware,
            allow_origins=settings.cors_origins,
            allow_credentials=True,
            allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
            allow_headers=[
                "Authorization",
                "Content-Type",
                "X-Request-ID",
                "X-Client",
                "Idempotency-Key",
            ],
            expose_headers=["X-Request-ID", "Retry-After", "Idempotency-Replayed"],
        )
    application.include_router(health_router)
    application.include_router(build_api_router())
    return application


app = create_app()
