from app.core.config import get_settings
from app.services.sync import purge_expired
from app.tasks.celery_app import PURGE_TASK_NAME, celery_app
from app.tasks.retry import TRANSIENT_ERRORS
from app.tasks.runtime import run_in_session

MAX_RETRIES = get_settings().task_max_retries
RETRY_BACKOFF_MAX_SECONDS = 300


def _purge_expired() -> dict[str, int]:
    return run_in_session(purge_expired)


purge_expired_task = celery_app.task(
    name=PURGE_TASK_NAME,
    acks_late=True,
    reject_on_worker_lost=True,
    autoretry_for=TRANSIENT_ERRORS,
    retry_backoff=True,
    retry_backoff_max=RETRY_BACKOFF_MAX_SECONDS,
    retry_jitter=True,
    max_retries=MAX_RETRIES,
)(_purge_expired)
