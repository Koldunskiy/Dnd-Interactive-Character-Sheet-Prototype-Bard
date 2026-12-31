import asyncio
import os
import subprocess
import sys
import time
import uuid
from collections.abc import Awaitable, Callable, Iterator
from datetime import timedelta
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import pytest
import redis
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.clock import utcnow
from app.models.idempotency import IdempotencyKey
from app.models.job_failure import JobFailure
from app.models.snapshot import CharacterSnapshot
from app.tasks.celery_app import PURGE_SNAPSHOTS_TASK_NAME, PURGE_TASK_NAME, celery_app
from tests.api.test_sync import create_character, new_user
from tests.integration.worker_tasks import BROKEN, FLAKY, SLOW

REDIS_URL = os.environ.get("AURELIA_TEST_REDIS_URL")
PG_URL = os.environ.get("AURELIA_TEST_PG_URL")
BACKEND_DIR = Path(__file__).resolve().parents[2]

pytestmark = pytest.mark.skipif(REDIS_URL is None, reason="AURELIA_TEST_REDIS_URL is not set")


class Worker:
    def __init__(self, node: str, log_path: Path, env: dict[str, str]) -> None:
        self.node = node
        self.log_path = log_path
        self.env = env
        self.process: subprocess.Popen[bytes] | None = None
        self._log: Any = None

    def output(self) -> str:
        if not self.log_path.exists():
            return ""
        return self.log_path.read_text(encoding="utf-8", errors="replace")

    def tail(self, lines: int = 40) -> str:
        return f"--- worker {self.node} log ---\n" + "\n".join(self.output().splitlines()[-lines:])

    def start(self) -> None:
        self._log = self.log_path.open("wb")
        self.process = subprocess.Popen(
            [
                sys.executable,
                "-m",
                "celery",
                "-A",
                "app.tasks.celery_app:celery_app",
                "worker",
                "-P",
                "solo",
                "-l",
                "INFO",
                "--without-gossip",
                "--without-mingle",
                "--without-heartbeat",
                "-I",
                "tests.integration.worker_tasks",
                "-n",
                f"{self.node}@%h",
            ],
            cwd=BACKEND_DIR,
            env=self.env,
            stdout=self._log,
            stderr=subprocess.STDOUT,
        )
        deadline = time.monotonic() + 60
        while time.monotonic() < deadline:
            if " ready." in self.output():
                return
            if self.process.poll() is not None:
                break
            time.sleep(0.25)
        pytest.fail(f"worker {self.node} did not become ready\n{self.tail()}")

    def kill(self) -> None:
        assert self.process is not None
        self.process.kill()
        self.process.wait(timeout=15)

    def stop(self) -> None:
        if self.process is not None and self.process.poll() is None:
            self.process.terminate()
            try:
                self.process.wait(timeout=20)
            except subprocess.TimeoutExpired:
                self.process.kill()
                self.process.wait(timeout=15)
        if self._log is not None:
            self._log.close()


@pytest.fixture
def redis_url() -> Iterator[str]:
    assert REDIS_URL is not None
    database = urlparse(REDIS_URL).path.lstrip("/")
    assert database.isdigit() and int(database) != 0, "the integration Redis database must not be 0"
    client = redis.Redis.from_url(REDIS_URL)
    client.flushdb()
    yield REDIS_URL
    client.flushdb()
    client.close()


@pytest.fixture
def make_worker(tmp_path: Path, redis_url: str) -> Iterator[Callable[..., Worker]]:
    assert PG_URL is not None
    started: list[Worker] = []

    def factory(node: str, **extra: str) -> Worker:
        env = {key: value for key, value in os.environ.items() if not key.startswith("AURELIA_")}
        env.update(
            AURELIA_REDIS_URL=redis_url,
            AURELIA_DATABASE_URL=PG_URL,
            AURELIA_TASK_MAX_RETRIES="2",
            PYTHONUNBUFFERED="1",
            **extra,
        )
        worker = Worker(node, tmp_path / f"{node}.worker.log", env)
        started.append(worker)
        return worker

    yield factory
    for worker in started:
        worker.stop()


def send(redis_url: str, name: str, *args: Any) -> None:
    with celery_app.connection_for_write(redis_url) as connection:
        celery_app.send_task(name, args=list(args), connection=connection)


def _lines(path: Path) -> list[str]:
    return path.read_text(encoding="utf-8").splitlines() if path.exists() else []


def _has_lines(path: Path, count: int) -> Callable[[], Awaitable[bool]]:
    async def check() -> bool:
        return len(_lines(path)) >= count

    return check


async def eventually(
    check: Callable[[], Awaitable[bool]], timeout: float, what: str, *workers: Worker
) -> None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if await check():
            return
        await asyncio.sleep(0.5)
    pytest.fail(f"timed out waiting for {what}\n" + "\n".join(w.tail() for w in workers))


async def _failures(sessionmaker: async_sessionmaker[AsyncSession]) -> list[JobFailure]:
    async with sessionmaker() as session:
        return list(await session.scalars(select(JobFailure)))


def _key(owner_id: uuid.UUID, key: str, created_at: Any) -> IdempotencyKey:
    return IdempotencyKey(
        user_id=owner_id, key=key, request_hash="a" * 64, status="done", created_at=created_at
    )


async def test_the_worker_runs_both_purge_tasks_against_live_redis_and_postgres(
    pg_client: AsyncClient,
    pg_sessionmaker: async_sessionmaker[AsyncSession],
    redis_url: str,
    make_worker: Callable[..., Worker],
) -> None:
    headers, owner_id = await new_user(pg_client, "daniel")
    hero = await create_character(pg_client, headers)
    character_id = uuid.UUID(hero["id"])
    old = utcnow() - timedelta(days=30)
    async with pg_sessionmaker() as session:
        await session.execute(
            update(CharacterSnapshot)
            .where(CharacterSnapshot.character_id == character_id)
            .values(created_at=old)
        )
        session.add_all(
            [
                _key(owner_id, "old", utcnow() - timedelta(hours=48)),
                _key(owner_id, "fresh", utcnow()),
            ]
        )
        session.add_all(
            CharacterSnapshot(character_id=character_id, version=version, data={}, created_at=old)
            for version in range(2, 26)
        )
        await session.commit()

    worker = make_worker("purge")
    worker.start()
    send(redis_url, PURGE_TASK_NAME)
    send(redis_url, PURGE_SNAPSHOTS_TASK_NAME)

    async def purged() -> bool:
        async with pg_sessionmaker() as session:
            keys = list(await session.scalars(select(IdempotencyKey.key)))
            versions = list(
                await session.scalars(
                    select(CharacterSnapshot.version)
                    .where(CharacterSnapshot.character_id == character_id)
                    .order_by(CharacterSnapshot.version)
                )
            )
        return keys == ["fresh"] and versions == list(range(6, 26))

    await eventually(purged, 60, "both purge tasks to finish", worker)
    assert await _failures(pg_sessionmaker) == []


async def test_a_transient_error_is_retried_by_the_worker_until_it_succeeds(
    pg_sessionmaker: async_sessionmaker[AsyncSession],
    redis_url: str,
    make_worker: Callable[..., Worker],
    tmp_path: Path,
) -> None:
    state = tmp_path / "flaky.log"
    worker = make_worker("retry")
    worker.start()
    send(redis_url, FLAKY, str(state), 2)
    await eventually(_has_lines(state, 3), 60, "three attempts", worker)
    await asyncio.sleep(3)
    assert len(_lines(state)) == 3
    assert await _failures(pg_sessionmaker) == []


async def test_exhausted_retries_end_in_job_failures_with_the_attempt_count(
    pg_sessionmaker: async_sessionmaker[AsyncSession],
    redis_url: str,
    make_worker: Callable[..., Worker],
    tmp_path: Path,
) -> None:
    state = tmp_path / "exhausted.log"
    worker = make_worker("exhausted")
    worker.start()
    send(redis_url, FLAKY, str(state), 100)

    async def stored() -> bool:
        return len(await _failures(pg_sessionmaker)) >= 1

    await eventually(stored, 60, "a dead-letter row", worker)
    await asyncio.sleep(2)
    rows = await _failures(pg_sessionmaker)
    assert len(rows) == 1
    assert rows[0].task_name == FLAKY
    assert rows[0].attempts == 3
    assert rows[0].error.startswith("ConnectionError: down")
    assert len(_lines(state)) == 3


async def test_a_programming_error_goes_straight_to_job_failures_without_retries(
    pg_sessionmaker: async_sessionmaker[AsyncSession],
    redis_url: str,
    make_worker: Callable[..., Worker],
    tmp_path: Path,
) -> None:
    state = tmp_path / "broken.log"
    worker = make_worker("broken")
    worker.start()
    send(redis_url, BROKEN, str(state))

    async def stored() -> bool:
        return len(await _failures(pg_sessionmaker)) >= 1

    await eventually(stored, 60, "a dead-letter row", worker)
    await asyncio.sleep(3)
    rows = await _failures(pg_sessionmaker)
    assert len(rows) == 1
    assert rows[0].task_name == BROKEN
    assert rows[0].attempts == 1
    assert rows[0].error == "RuntimeError: bug"
    assert len(_lines(state)) == 1


@pytest.mark.skipif(
    sys.platform == "win32",
    reason="the Celery solo worker on Windows never runs the kombu restore_visible sweep; "
    "the redelivery scenario is verified in the Linux CI",
)
async def test_a_task_is_redelivered_after_the_worker_is_killed(
    redis_url: str, make_worker: Callable[..., Worker], tmp_path: Path
) -> None:
    state = tmp_path / "slow.log"
    release = tmp_path / "release"
    first = make_worker("first", AURELIA_TASK_VISIBILITY_TIMEOUT_SECONDS="5")
    first.start()
    send(redis_url, SLOW, str(state), str(release))
    await eventually(_has_lines(state, 1), 30, "the first start", first)
    first.kill()
    release.write_text("go", encoding="utf-8")
    await asyncio.sleep(7)

    second = make_worker("second", AURELIA_TASK_VISIBILITY_TIMEOUT_SECONDS="5")
    second.start()
    await eventually(_has_lines(state, 3), 150, "redelivery and completion", first, second)
    await asyncio.sleep(3)
    entries = [line.split() for line in _lines(state)]
    assert [entry[0] for entry in entries] == ["start", "start", "done"]
    assert first.process is not None and second.process is not None
    assert entries[0][1] == str(first.process.pid)
    assert entries[1][1] == entries[2][1] == str(second.process.pid)
