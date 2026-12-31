import unicodedata


def normalize_username(value: str) -> str:
    composed = unicodedata.normalize("NFKC", value).strip().casefold()
    return unicodedata.normalize("NFKC", composed)
