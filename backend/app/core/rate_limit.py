import math
import time

from app.core.errors import AppError

_windows: dict[str, list[float]] = {}


def reset_rate_limits() -> None:
    _windows.clear()


def check_rate_limit(key: str, limit: int, now: float | None = None) -> None:
    moment = time.monotonic() if now is None else now
    cutoff = moment - 60.0
    timestamps = [value for value in _windows.get(key, []) if value > cutoff]
    if len(timestamps) >= limit:
        retry_after = max(1, math.ceil(60.0 - (moment - timestamps[0])))
        raise AppError(
            429,
            "rate_limited",
            "Too many requests",
            headers={"Retry-After": str(retry_after)},
        )
    timestamps.append(moment)
    _windows[key] = timestamps
