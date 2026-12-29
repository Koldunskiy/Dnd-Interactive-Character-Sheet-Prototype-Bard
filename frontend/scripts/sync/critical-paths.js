import { splitPointer } from "./json-patch.js";

export const CRITICAL_PATHS = Object.freeze([
  "/combat/hp",
  "/spellcasting/slotsUsed",
  "/combat/ki",
  "/combat/practiced",
  "/combat/hitDice/remaining",
  "/combat/artificerResources",
  "/inventory/items",
  "/inventory/currency",
  "/profile/level"
]);

function isPrefix(shorter, longer) {
  return (
    shorter.length <= longer.length && shorter.every((token, index) => longer[index] === token)
  );
}

export function pathsOverlap(first, second) {
  const left = splitPointer(first);
  const right = splitPointer(second);
  return isPrefix(left, right) || isPrefix(right, left);
}

export function isCritical(path) {
  return CRITICAL_PATHS.some((critical) => pathsOverlap(path, critical));
}

function escapeToken(token) {
  return token.replaceAll("~", "~0").replaceAll("/", "~1");
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function sameValue(left, right) {
  return JSON.stringify(sortKeys(left)) === JSON.stringify(sortKeys(right));
}

function sortKeys(value) {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, sortKeys(value[key])])
    );
  }
  return value;
}

export function diffPaths(oldValue, newValue, base = "") {
  if (sameValue(oldValue, newValue)) return [];
  if (isPlainObject(oldValue) && isPlainObject(newValue)) {
    const found = [];
    for (const key of [...new Set([...Object.keys(oldValue), ...Object.keys(newValue)])].sort()) {
      const child = `${base}/${escapeToken(key)}`;
      if (Object.hasOwn(oldValue, key) && Object.hasOwn(newValue, key)) {
        found.push(...diffPaths(oldValue[key], newValue[key], child));
      } else {
        found.push(child);
      }
    }
    return found;
  }
  return [base || "/"];
}

export function criticalConflicts(patchPaths, serverPaths) {
  const conflicts = [];
  for (const patchPath of patchPaths) {
    const patchTokens = splitPointer(patchPath);
    for (const serverPath of serverPaths) {
      if (!pathsOverlap(patchPath, serverPath)) continue;
      const region = patchTokens.length >= splitPointer(serverPath).length ? patchPath : serverPath;
      if (isCritical(region)) {
        conflicts.push(patchPath);
        break;
      }
    }
  }
  return conflicts;
}
