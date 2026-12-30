import tomllib
from pathlib import Path
from typing import Any

import pytest

PYPROJECT = Path(__file__).resolve().parents[2] / "pyproject.toml"
REQUIRED_FILTERS = (
    "error:The HMAC key is:Warning",
    "error:Setting per-request cookies:DeprecationWarning",
    "error:No path_separator found in configuration:DeprecationWarning",
)


def _configured_filters() -> list[str]:
    data = tomllib.loads(PYPROJECT.read_text(encoding="utf-8"))
    options: dict[str, Any] = data.get("tool", {}).get("pytest", {}).get("ini_options", {})
    filters: list[str] = options.get("filterwarnings", [])
    return filters


@pytest.mark.parametrize("required", REQUIRED_FILTERS)
def test_known_warnings_are_turned_into_errors(required: str) -> None:
    assert required in _configured_filters()
