import sys
from collections import defaultdict
from pathlib import Path

from prometheus_client.parser import text_string_to_metric_families

DURATION = "aurelia_http_request_duration_seconds"

Key = tuple[str, str]


def route_latency(text: str) -> dict[Key, dict[str, float]]:
    text = text.lstrip("\ufeff").replace("\r\n", "\n")
    buckets: dict[Key, list[tuple[float, float]]] = defaultdict(list)
    counts: dict[Key, float] = {}
    sums: dict[Key, float] = {}
    for family in text_string_to_metric_families(text):
        if family.name != DURATION:
            continue
        for sample in family.samples:
            key = (sample.labels["method"], sample.labels["route"])
            if sample.name == f"{DURATION}_bucket":
                buckets[key].append((float(sample.labels["le"]), sample.value))
            elif sample.name == f"{DURATION}_count":
                counts[key] = sample.value
            elif sample.name == f"{DURATION}_sum":
                sums[key] = sample.value
    result: dict[Key, dict[str, float]] = {}
    for key, count in counts.items():
        if count == 0:
            continue
        target = 0.95 * count
        bound = next(
            (upper for upper, cumulative in sorted(buckets[key]) if cumulative >= target),
            float("inf"),
        )
        result[key] = {
            "count": count,
            "mean_ms": sums[key] / count * 1000,
            "p95_le_ms": bound * 1000,
        }
    return result


def format_table(latency: dict[Key, dict[str, float]]) -> str:
    lines = [f"{'method':<7}{'route':<34}{'count':>8}{'mean ms':>10}{'p95 <= ms':>11}"]
    ordered = sorted(latency.items(), key=lambda entry: entry[1]["p95_le_ms"], reverse=True)
    for (method, route), stats in ordered:
        lines.append(
            f"{method:<7}{route:<34}{stats['count']:>8.0f}"
            f"{stats['mean_ms']:>10.1f}{stats['p95_le_ms']:>11.0f}"
        )
    return "\n".join(lines)


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit("usage: python summarize_metrics.py <metrics.txt>")
    text = Path(sys.argv[1]).read_text(encoding="utf-8-sig")
    print(format_table(route_latency(text)))


if __name__ == "__main__":
    main()
