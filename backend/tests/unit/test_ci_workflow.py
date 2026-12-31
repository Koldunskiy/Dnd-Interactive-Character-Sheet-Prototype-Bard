from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
WORKFLOW = REPO_ROOT / ".github" / "workflows" / "backend.yml"
SEQUENCE = [
    "alembic upgrade head",
    "alembic downgrade base",
    "alembic upgrade head",
    "alembic check",
]


def _text() -> str:
    return WORKFLOW.read_text(encoding="utf-8")


def test_the_workflow_runs_the_migration_sequence_in_order() -> None:
    text = _text()
    position = 0
    for command in SEQUENCE:
        found = text.find(command, position)
        assert found != -1, f"{command!r} is missing or out of order"
        position = found + len(command)


def test_the_migration_step_runs_before_pytest_on_the_service_database() -> None:
    text = _text()
    assert "alembic check" in text
    assert "run: pytest" in text
    assert text.index("alembic check") < text.index("run: pytest")
    assert "AURELIA_DATABASE_URL: ${{ env.AURELIA_TEST_PG_URL }}" in text


def test_the_migration_step_stops_on_the_first_failure() -> None:
    text = _text()
    assert "set -euo pipefail" in text
    assert text.index("set -euo pipefail") < text.index("alembic upgrade head")
