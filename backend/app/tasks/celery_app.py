import time
from typing import Any

from celery import Celery
from celery.signals import before_task_publish

from app.core.config import get_settings
from app.core.metrics import PUBLISHED_AT_HEADER

PURGE_TASK_NAME = "app.tasks.maintenance.purge_expired"
PURGE_SNAPSHOTS_TASK_NAME = "app.tasks.maintenance.purge_snapshots"
PURGE_INTERVAL_SECONDS = 3600

celery_app = Celery(
    "aurelia",
    broker=get_settings().redis_url,
    include=["app.tasks.maintenance", "app.tasks.dead_letter"],
)
celery_app.conf.update(
    task_acks_late=True,
    task_reject_on_worker_lost=True,
    worker_prefetch_multiplier=1,
    task_serializer="json",
    result_serializer="json",
    accept_content=["json"],
    task_ignore_result=True,
    timezone="UTC",
    enable_utc=True,
    broker_connection_retry_on_startup=True,
    broker_transport_options={"visibility_timeout": get_settings().task_visibility_timeout_seconds},
    beat_schedule={
        "purge-expired-sync-records": {
            "task": PURGE_TASK_NAME,
            "schedule": float(PURGE_INTERVAL_SECONDS),
        },
        "purge-old-snapshots": {
            "task": PURGE_SNAPSHOTS_TASK_NAME,
            "schedule": float(PURGE_INTERVAL_SECONDS),
        },
    },
)


def stamp_publish_time(headers: dict[str, Any] | None = None, **_: Any) -> None:
    if headers is not None:
        headers[PUBLISHED_AT_HEADER] = time.time()


before_task_publish.connect(stamp_publish_time, weak=False, dispatch_uid="aurelia-publish-time")
