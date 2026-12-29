import copy
import json
from pathlib import Path

import pytest

from app.services.json_patch import PatchError, apply_patch, split_pointer

VECTORS = json.loads(
    (Path(__file__).resolve().parents[3] / "docs" / "sync-test-vectors.json").read_text("utf-8")
)


@pytest.mark.parametrize("case", VECTORS["patch_cases"], ids=lambda case: case["name"])
def test_patch_vectors(case: dict) -> None:
    original = copy.deepcopy(case["doc"])
    if case.get("error"):
        with pytest.raises(PatchError):
            apply_patch(case["doc"], case["patch"])
    else:
        assert apply_patch(case["doc"], case["patch"]) == case["result"]
    assert case["doc"] == original


def test_split_pointer_unescapes_tokens() -> None:
    assert split_pointer("/a~1b/m~0n") == ["a/b", "m~n"]
    assert split_pointer("/") == [""]


def test_input_values_are_not_shared_with_the_result() -> None:
    value = {"x": [1]}
    result = apply_patch({"a": 0}, [{"op": "replace", "path": "/a", "value": value}])
    value["x"].append(2)
    assert result == {"a": {"x": [1]}}
