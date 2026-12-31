import pytest

from app.core.usernames import normalize_username

CASES = [
    ("Daniel", "daniel"),
    ("DANIEL", "daniel"),
    ("\uff24\uff21\uff2e\uff29\uff25\uff2c", "daniel"),
    ("\u212aevin", "kevin"),
    ("\u017fara", "sara"),
    ("stra\u00dfe", "strasse"),
    ("STRASSE", "strasse"),
    ("\ufb01sh", "fish"),
    ("  daniel  ", "daniel"),
    ("\u3000daniel\u3000", "daniel"),
    ("\u0130", "i\u0307"),
    ("\u01f0", "\u01f0"),
    ("j\u030c", "\u01f0"),
]


@pytest.mark.parametrize(("raw", "expected"), CASES)
def test_normalization_maps_lookalike_forms_to_one_login(raw: str, expected: str) -> None:
    assert normalize_username(raw) == expected


@pytest.mark.parametrize(("raw", "expected"), CASES)
def test_normalization_is_idempotent(raw: str, expected: str) -> None:
    assert normalize_username(expected) == expected


def test_dotted_capital_i_is_not_the_plain_letter_i() -> None:
    assert normalize_username("\u0130") != "i"
    assert normalize_username("\u0130") == "i\u0307"
