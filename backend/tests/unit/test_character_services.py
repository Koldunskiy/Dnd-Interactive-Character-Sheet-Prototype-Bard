import pytest

from app.core.errors import AppError
from app.schemas.character import validate_sheet_data
from app.services import characters as characters_service


def test_ui_key_is_rejected() -> None:
    with pytest.raises(ValueError):
        validate_sheet_data({"ui": {"turn": 1}})


def test_oversized_documents_are_rejected() -> None:
    with pytest.raises(ValueError):
        validate_sheet_data({"blob": "x" * 300_000})


def test_valid_documents_pass() -> None:
    document = {"profile": {"id": "hero"}}
    assert validate_sheet_data(document) == document


def test_migration_mechanism_upgrades_old_documents_step_by_step(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def to_two(data: dict) -> dict:
        return {**data, "migrated_to": 2}

    def to_three(data: dict) -> dict:
        return {**data, "migrated_to": 3}

    monkeypatch.setattr(characters_service, "CURRENT_SCHEMA_VERSION", 3)
    monkeypatch.setattr(characters_service, "SHEET_MIGRATIONS", {1: to_two, 2: to_three})
    data, version = characters_service.migrate_sheet({"name": "old"}, 1)
    assert version == 3
    assert data == {"name": "old", "migrated_to": 3}
    current, same = characters_service.migrate_sheet({"name": "new"}, 3)
    assert (current, same) == ({"name": "new"}, 3)


def test_unsupported_or_unmigratable_versions_are_rejected(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    with pytest.raises(AppError) as newer:
        characters_service.migrate_sheet({}, characters_service.CURRENT_SCHEMA_VERSION + 1)
    assert newer.value.status_code == 422
    assert newer.value.code == "unsupported_schema_version"
    monkeypatch.setattr(characters_service, "CURRENT_SCHEMA_VERSION", 2)
    monkeypatch.setattr(characters_service, "SHEET_MIGRATIONS", {})
    with pytest.raises(AppError) as missing:
        characters_service.migrate_sheet({}, 1)
    assert missing.value.code == "unsupported_schema_version"
