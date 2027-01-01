import os

from prometheus_client import (
    CONTENT_TYPE_LATEST,
    REGISTRY,
    CollectorRegistry,
    Counter,
    Histogram,
    generate_latest,
    multiprocess,
)

MULTIPROC_ENV = "PROMETHEUS_MULTIPROC_DIR"
EXCLUDED_ROUTES = frozenset({"/metrics"})
UNMATCHED_ROUTE = "unmatched"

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
    "REQUESTS_TOTAL",
    "REQUEST_DURATION_SECONDS",
    "REQUEST_ERRORS_TOTAL",
    "SYNC_CONFLICTS_TOTAL",
    "UNMATCHED_ROUTE",
    "record_request",
    "render_metrics",
]


def record_request(method: str, route: str, status: int, seconds: float) -> None:
    if route in EXCLUDED_ROUTES:
        return
    REQUESTS_TOTAL.labels(method, route, str(status)).inc()
    REQUEST_DURATION_SECONDS.labels(method, route).observe(seconds)
    if status >= 500:
        REQUEST_ERRORS_TOTAL.labels(method, route).inc()


def render_metrics() -> bytes:
    if os.environ.get(MULTIPROC_ENV):
        registry = CollectorRegistry()
        multiprocess.MultiProcessCollector(registry)  # type: ignore[no-untyped-call]
        return generate_latest(registry)
    return generate_latest(REGISTRY)
