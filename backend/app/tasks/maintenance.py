from collections.abc import Callable
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.services.snapshots import purge_snapshots
from app.services.sync import purge_expired
from app.tasks.celery_app import PURGE_SNAPSHOTS_TASK_NAME, PURGE_TASK_NAME, celery_app
from app.tasks.retry import TRANSIENT_ERRORS
from app.tasks.runtime import run_in_session

MAX_RETRIES = get_settings().task_max_retries
RETRY_BACKOFF_MAX_SECONDS = 300


def _purge_expired() -> dict[str, int]:
    return run_in_session(purge_expired)


def _purge_snapshots() -> dict[str, int]:
    settings = get_settings()

    async def work(session: AsyncSession) -> int:
        return await purge_snapshots(
            session, settings.snapshot_keep_versions, settings.snapshot_daily_window_days
        )

    return {"snapshots": run_in_session(work)}


def _register(name: str, function: Callable[[], dict[str, int]]) -> Any:
    return celery_app.task(
        name=name,
        acks_late=True,
        reject_on_worker_lost=True,
        autoretry_for=TRANSIENT_ERRORS,
        retry_backoff=True,
        retry_backoff_max=RETRY_BACKOFF_MAX_SECONDS,
        retry_jitter=True,
        max_retries=MAX_RETRIES,
    )(function)


purge_expired_task = _register(PURGE_TASK_NAME, _purge_expired)
purge_snapshots_task = _register(PURGE_SNAPSHOTS_TASK_NAME, _purge_snapshots)
