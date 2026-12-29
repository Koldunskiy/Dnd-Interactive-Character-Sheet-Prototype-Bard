from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.api.health import router as health_router
from app.api.router import build_api_router
from app.db.session import dispose_engine


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    yield
    await dispose_engine()


def create_app() -> FastAPI:
    application = FastAPI(title="Aurelia API", version="0.1.0", lifespan=lifespan)
    application.include_router(health_router)
    application.include_router(build_api_router())
    return application


app = create_app()
