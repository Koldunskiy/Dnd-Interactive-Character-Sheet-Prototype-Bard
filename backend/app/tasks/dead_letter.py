import json
import logging
from typing import Any

from celery.signals import task_failure
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.job_failure import JobFailure
from app.tasks.runtime import run_in_session

logger = logging.getLogger(__name__)

ERROR_LIMIT = 2000


def record_failure(
    sender: Any = None,
    task_id: str | None = None,
    exception: BaseException | None = None,
    args: Any = None,
    kwargs: Any = None,
    **_: Any,
) -> None:
    name = str(getattr(sender, "name", None) or "unknown")
    try:
        retries = getattr(getattr(sender, "request", None), "retries", 0) or 0
        payload = json.loads(
            json.dumps(
                {"task_id": task_id, "args": list(args or ()), "kwargs": dict(kwargs or {})},
                default=str,
            )
        )
        error = f"{type(exception).__name__}: {exception}"[:ERROR_LIMIT]
        attempts = int(retries) + 1

        async def _store(session: AsyncSession) -> None:
            session.add(JobFailure(task_name=name, payload=payload, error=error, attempts=attempts))
            await session.commit()

        run_in_session(_store)
    except Exception:
        logger.exception("dead-letter record failed for task %s", name)


task_failure.connect(record_failure, weak=False, dispatch_uid="aurelia-dead-letter")
