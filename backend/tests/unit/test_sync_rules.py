import json
from pathlib import Path

import pytest

from app.services.sync_rules import (
    CRITICAL_PATHS,
    critical_conflicts,
    diff_paths,
    is_critical,
    paths_overlap,
    value_at,
)

VECTORS = json.loads(
    (Path(__file__).resolve().parents[3] / "docs" / "sync-test-vectors.json").read_text("utf-8")
)


def test_critical_list_matches_the_shared_vectors() -> None:
    assert list(CRITICAL_PATHS) == VECTORS["critical_paths"]


@pytest.mark.parametrize(
    "case", VECTORS["overlap_cases"], ids=lambda case: f"{case['a']}|{case['b']}"
)
def test_overlap_vectors(case: dict) -> None:
    assert paths_overlap(case["a"], case["b"]) is case["overlap"]
    assert paths_overlap(case["b"], case["a"]) is case["overlap"]


@pytest.mark.parametrize("case", VECTORS["critical_cases"], ids=lambda case: case["path"])
def test_critical_vectors(case: dict) -> None:
    assert is_critical(case["path"]) is case["critical"]


@pytest.mark.parametrize("case", VECTORS["diff_cases"], ids=lambda case: json.dumps(case["new"]))
def test_diff_vectors(case: dict) -> None:
    assert diff_paths(case["old"], case["new"]) == case["paths"]


@pytest.mark.parametrize("case", VECTORS["conflict_cases"], ids=lambda case: case["name"])
def test_conflict_vectors(case: dict) -> None:
    assert critical_conflicts(case["patch"], case["server"]) == case["conflicts"]


def test_value_at_reads_objects_lists_and_missing_paths() -> None:
    document = {"a": {"b": [10, {"c": 5}]}}
    assert value_at(document, "/a/b/1/c") == 5
    assert value_at(document, "/a/b/0") == 10
    assert value_at(document, "/a/x") is None
    assert value_at(document, "/a/b/9") is None
