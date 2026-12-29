from collections.abc import Iterable, Mapping
from typing import Any

from app.services.json_patch import split_pointer

OVERLAP = 50
CRITICAL_PATHS: tuple[str, ...] = (
    "/combat/hp",
    "/spellcasting/slotsUsed",
    "/combat/ki",
    "/combat/practiced",
    "/combat/hitDice/remaining",
    "/combat/artificerResources",
    "/inventory/items",
    "/inventory/currency",
    "/profile/level",
)


def _is_prefix(shorter: list[str], longer: list[str]) -> bool:
    return len(shorter) <= len(longer) and longer[: len(shorter)] == shorter


def paths_overlap(first: str, second: str) -> bool:
    left, right = split_pointer(first), split_pointer(second)
    return _is_prefix(left, right) or _is_prefix(right, left)


def is_critical(path: str) -> bool:
    return any(paths_overlap(path, critical) for critical in CRITICAL_PATHS)


def _escape(token: str) -> str:
    return token.replace("~", "~0").replace("/", "~1")


def diff_paths(old: Any, new: Any, base: str = "") -> list[str]:
    if old == new:
        return []
    if isinstance(old, Mapping) and isinstance(new, Mapping):
        found: list[str] = []
        for key in sorted(set(old) | set(new)):
            child = f"{base}/{_escape(str(key))}"
            if key in old and key in new:
                found.extend(diff_paths(old[key], new[key], child))
            else:
                found.append(child)
        return found
    return [base or "/"]


def critical_conflicts(patch_paths: Iterable[str], server_paths: Iterable[str]) -> list[str]:
    server = list(server_paths)
    conflicts: list[str] = []
    for patch_path in patch_paths:
        patch_tokens = split_pointer(patch_path)
        for server_path in server:
            server_tokens = split_pointer(server_path)
            if not paths_overlap(patch_path, server_path):
                continue
            region = patch_path if len(patch_tokens) >= len(server_tokens) else server_path
            if is_critical(region):
                conflicts.append(patch_path)
                break
    return conflicts


def value_at(document: Any, path: str) -> Any:
    current = document
    for token in split_pointer(path):
        if isinstance(current, dict) and token in current:
            current = current[token]
        elif isinstance(current, list) and token.isdigit() and int(token) < len(current):
            current = current[int(token)]
        else:
            return None
    return current
