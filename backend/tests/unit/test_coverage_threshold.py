import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
REQUIRED_MINIMUM = 80


def _threshold(relative_path: str, pattern: str) -> int:
    text = (ROOT / relative_path).read_text(encoding="utf-8")
    match = re.search(pattern, text, re.MULTILINE)
    assert match is not None, f"coverage threshold not found in {relative_path}"
    return int(match.group(1))


def _local_gate_threshold() -> int:
    return _threshold("scripts/verify.ps1", r"^\$CoverageMin\s*=\s*(\d+)\s*$")


def _ci_threshold() -> int:
    return _threshold(".github/workflows/backend.yml", r"--cov-fail-under=(\d+)")


def test_local_gate_requires_the_specified_coverage() -> None:
    assert _local_gate_threshold() >= REQUIRED_MINIMUM


def test_ci_requires_the_specified_coverage() -> None:
    assert _ci_threshold() >= REQUIRED_MINIMUM


def test_local_gate_and_ci_use_the_same_threshold() -> None:
    assert _local_gate_threshold() == _ci_threshold()
