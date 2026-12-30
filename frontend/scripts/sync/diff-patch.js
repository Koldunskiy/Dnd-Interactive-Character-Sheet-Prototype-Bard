import { diffPaths } from "./critical-paths.js";
import { splitPointer } from "./json-patch.js";
import { MAX_PATCH_OPS } from "./local-store.js";

export const MAX_PATCH_PATH_LENGTH = 512;

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function jsonClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function escapeToken(token) {
  return token.replaceAll("~", "~0").replaceAll("/", "~1");
}

export function toSheetData(state) {
  if (!isPlainObject(state)) throw new TypeError("state must be an object");
  const data = jsonClone(state);
  delete data.ui;
  return data;
}

function lookup(document, tokens) {
  let current = document;
  for (const token of tokens) {
    if (!isPlainObject(current) || !Object.hasOwn(current, token)) return { found: false };
    current = current[token];
  }
  return { found: true, value: current };
}

function operationFor(path, before, after) {
  const tokens = splitPointer(path);
  const next = lookup(after, tokens);
  if (!next.found) return { op: "remove", path };
  const op = lookup(before, tokens).found ? "replace" : "add";
  return { op, path, value: next.value };
}

function isTooLarge(patch) {
  return (
    patch.length > MAX_PATCH_OPS || patch.some((entry) => entry.path.length > MAX_PATCH_PATH_LENGTH)
  );
}

export function buildPatch(before, after) {
  const oldData = toSheetData(before);
  const newData = toSheetData(after);
  const paths = diffPaths(oldData, newData);
  let patch = paths.map((path) => operationFor(path, oldData, newData));
  if (isTooLarge(patch)) {
    const topLevel = new Set(paths.map((path) => `/${escapeToken(splitPointer(path)[0])}`));
    patch = [...topLevel].map((path) => operationFor(path, oldData, newData));
  }
  if (isTooLarge(patch)) throw new RangeError("patch is too large to send");
  return patch;
}
