import json
import logging

import pytest

from app.core.errors import AppError
from app.core.logging import JsonFormatter, request_id_var
from app.core.rate_limit import check_rate_limit, reset_rate_limits


def test_json_formatter_includes_request_id_and_extras() -> None:
    token = request_id_var.set("req-42")
    try:
        record = logging.LogRecord(
            "app.test", logging.INFO, __file__, 1, "hello %s", ("world",), None
        )
        record.status = 201
        payload = json.loads(JsonFormatter().format(record))
    finally:
        request_id_var.reset(token)
    assert payload["message"] == "hello world"
    assert payload["level"] == "INFO"
    assert payload["logger"] == "app.test"
    assert payload["request_id"] == "req-42"
    assert payload["status"] == 201


def test_rate_limit_blocks_after_the_limit_and_expires() -> None:
    reset_rate_limits()
    for index in range(3):
        check_rate_limit("k", 3, now=100.0 + index)
    with pytest.raises(AppError) as error:
        check_rate_limit("k", 3, now=103.0)
    assert error.value.status_code == 429
    assert error.value.headers is not None
    assert int(error.value.headers["Retry-After"]) >= 1
    check_rate_limit("k", 3, now=100.0 + 61.0)


def test_rate_limit_keys_are_independent() -> None:
    reset_rate_limits()
    check_rate_limit("a", 1, now=1.0)
    check_rate_limit("b", 1, now=1.0)
    with pytest.raises(AppError):
        check_rate_limit("a", 1, now=2.0)
