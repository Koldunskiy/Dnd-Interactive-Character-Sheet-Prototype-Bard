import copy
from collections.abc import Mapping, Sequence
from typing import Any


class PatchError(ValueError):
    pass


def split_pointer(path: str) -> list[str]:
    if not isinstance(path, str) or not path.startswith("/"):
        raise PatchError("path must be a JSON Pointer starting with /")
    tokens = path[1:].split("/")
    result: list[str] = []
    for token in tokens:
        index = 0
        while True:
            index = token.find("~", index)
            if index == -1:
                break
            if token[index + 1 : index + 2] not in ("0", "1"):
                raise PatchError("invalid escape in JSON Pointer")
            index += 2
        result.append(token.replace("~1", "/").replace("~0", "~"))
    return result


def _list_index(token: str, length: int, *, allow_end: bool) -> int:
    if token == "-" and allow_end:
        return length
    if not token.isdigit() or (len(token) > 1 and token.startswith("0")):
        raise PatchError("invalid array index")
    index = int(token)
    limit = length if allow_end else length - 1
    if index > limit:
        raise PatchError("array index out of range")
    return index


def _walk(document: Any, tokens: Sequence[str]) -> Any:
    current = document
    for token in tokens:
        if isinstance(current, dict):
            if token not in current:
                raise PatchError("path does not exist")
            current = current[token]
        elif isinstance(current, list):
            current = current[_list_index(token, len(current), allow_end=False)]
        else:
            raise PatchError("path goes through a scalar value")
    return current


def _apply_one(document: dict[str, Any], entry: Mapping[str, Any]) -> None:
    operation = entry.get("op")
    if operation not in ("add", "replace", "remove"):
        raise PatchError("unsupported patch op")
    tokens = split_pointer(entry.get("path", ""))
    if not tokens or tokens == [""]:
        raise PatchError("the document root cannot be patched")
    parent = _walk(document, tokens[:-1])
    key = tokens[-1]
    if operation != "remove" and "value" not in entry:
        raise PatchError("value is required")
    value = copy.deepcopy(entry.get("value"))
    if isinstance(parent, dict):
        if operation == "add":
            parent[key] = value
        elif key not in parent:
            raise PatchError("path does not exist")
        elif operation == "replace":
            parent[key] = value
        else:
            del parent[key]
    elif isinstance(parent, list):
        if operation == "add":
            parent.insert(_list_index(key, len(parent), allow_end=True), value)
        else:
            index = _list_index(key, len(parent), allow_end=False)
            if operation == "replace":
                parent[index] = value
            else:
                del parent[index]
    else:
        raise PatchError("path goes through a scalar value")


def apply_patch(document: dict[str, Any], patch: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    result = copy.deepcopy(document)
    for entry in patch:
        _apply_one(result, entry)
    return result
