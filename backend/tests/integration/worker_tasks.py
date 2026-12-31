import os
import time
from pathlib import Path

from app.tasks.celery_app import celery_app
from app.tasks.maintenance import MAX_RETRIES, RETRY_BACKOFF_MAX_SECONDS
from app.tasks.retry import TRANSIENT_ERRORS

FLAKY = "b08.flaky"
BROKEN = "b08.broken"
SLOW = "b08.slow"


def _task(name: str):
    return celery_app.task(
        name=name,
        acks_late=True,
        reject_on_worker_lost=True,
        autoretry_for=TRANSIENT_ERRORS,
        retry_backoff=True,
        retry_backoff_max=RETRY_BACKOFF_MAX_SECONDS,
        retry_jitter=True,
        max_retries=MAX_RETRIES,
    )


def _append(path: str, line: str) -> None:
    with open(path, "a", encoding="utf-8") as handle:
        handle.write(line + "\n")


def _runs(path: str) -> int:
    return len(Path(path).read_text(encoding="utf-8").splitlines())


@_task(FLAKY)
def flaky(state: str, failures: int) -> str:
    _append(state, f"run {os.getpid()}")
    if _runs(state) <= failures:
        raise ConnectionError("down")
    return "ok"


@_task(BROKEN)
def broken(state: str) -> str:
    _append(state, f"run {os.getpid()}")
    raise RuntimeError("bug")


@_task(SLOW)
def slow(state: str, release: str) -> str:
    _append(state, f"start {os.getpid()}")
    deadline = time.monotonic() + 120
    while not Path(release).exists() and time.monotonic() < deadline:
        time.sleep(0.2)
    _append(state, f"done {os.getpid()}")
    return "done"
