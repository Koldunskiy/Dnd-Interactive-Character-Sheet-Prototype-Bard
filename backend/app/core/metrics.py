import os
from collections.abc import Iterator
from dataclasses import dataclass

from prometheus_client import (
    CONTENT_TYPE_LATEST,
    REGISTRY,
    CollectorRegistry,
    Counter,
    Histogram,
    generate_latest,
    multiprocess,
)
from prometheus_client.core import GaugeMetricFamily, Metric
from prometheus_client.registry import Collector

MULTIPROC_ENV = "PROMETHEUS_MULTIPROC_DIR"
EXCLUDED_ROUTES = frozenset({"/metrics"})
UNMATCHED_ROUTE = "unmatched"
QUEUE_NAME = "celery"
PUBLISHED_AT_HEADER = "aurelia_published_at"

REQUESTS_TOTAL = Counter(
    "aurelia_http_requests_total",
    "HTTP requests handled by the API.",
    ["method", "route", "status"],
)
REQUEST_ERRORS_TOTAL = Counter(
    "aurelia_http_request_errors_total",
    "HTTP responses with a 5xx status.",
    ["method", "route"],
)
REQUEST_DURATION_SECONDS = Histogram(
    "aurelia_http_request_duration_seconds",
    "HTTP request duration in seconds.",
    ["method", "route"],
    buckets=(0.005, 0.01, 0.025, 0.05, 0.1, 0.2, 0.3, 0.5, 1.0, 2.5, 5.0),
)
SYNC_CONFLICTS_TOTAL = Counter(
    "aurelia_sync_conflicts_total",
    "Sync operations answered with a conflict.",
)

__all__ = [
    "CONTENT_TYPE_LATEST",
    "PUBLISHED_AT_HEADER",
    "QUEUE_NAME",
    "REQUESTS_TOTAL",
    "REQUEST_DURATION_SECONDS",
    "REQUEST_ERRORS_TOTAL",
    "SYNC_CONFLICTS_TOTAL",
    "UNMATCHED_ROUTE",
    "OperationalSnapshot",
    "record_request",
    "render_metrics",
]


@dataclass(frozen=True)
class OperationalSnapshot:
    queue_depth: int | None = None
    queue_oldest_age_seconds: float | None = None
    dead_letter_jobs: int | None = None


class _OperationalCollector(Collector):
    def __init__(self, snapshot: OperationalSnapshot) -> None:
        self._snapshot = snapshot

    def collect(self) -> Iterator[Metric]:
        snapshot = self._snapshot
        source_up = GaugeMetricFamily(
            "aurelia_metrics_source_up",
            "1 when the source of the operational gauges answered.",
            labels=["source"],
        )
        source_up.add_metric(["redis"], 1.0 if snapshot.queue_depth is not None else 0.0)
        source_up.add_metric(["database"], 1.0 if snapshot.dead_letter_jobs is not None else 0.0)
        yield source_up
        if snapshot.queue_depth is not None:
            depth = GaugeMetricFamily(
                "aurelia_queue_depth",
                "Messages waiting in the Celery queue.",
                labels=["queue"],
            )
            depth.add_metric([QUEUE_NAME], float(snapshot.queue_depth))
            yield depth
        if snapshot.queue_oldest_age_seconds is not None:
            age = GaugeMetricFamily(
                "aurelia_queue_oldest_message_age_seconds",
                "Age of the oldest message waiting in the Celery queue.",
                labels=["queue"],
            )
            age.add_metric([QUEUE_NAME], snapshot.queue_oldest_age_seconds)
            yield age
        if snapshot.dead_letter_jobs is not None:
            dead_letters = GaugeMetricFamily(
                "aurelia_dead_letter_jobs",
                "Rows in the dead-letter table.",
            )
            dead_letters.add_metric([], float(snapshot.dead_letter_jobs))
            yield dead_letters


def record_request(method: str, route: str, status: int, seconds: float) -> None:
    if route in EXCLUDED_ROUTES:
        return
    REQUESTS_TOTAL.labels(method, route, str(status)).inc()
    REQUEST_DURATION_SECONDS.labels(method, route).observe(seconds)
    if status >= 500:
        REQUEST_ERRORS_TOTAL.labels(method, route).inc()


def render_metrics(snapshot: OperationalSnapshot | None = None) -> bytes:
    if os.environ.get(MULTIPROC_ENV):
        registry = CollectorRegistry()
        multiprocess.MultiProcessCollector(registry)  # type: ignore[no-untyped-call]
        body = generate_latest(registry)
    else:
        body = generate_latest(REGISTRY)
    if snapshot is None:
        return body
    operational = CollectorRegistry()
    operational.register(_OperationalCollector(snapshot))
    return body + generate_latest(operational)
