import { META } from "./engine.js";
import { PatchError, applyPatch } from "./json-patch.js";

export const SUPPORTED_SCHEMA_VERSION = 1;

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function sameSheet(left, right) {
  if (Array.isArray(left) || Array.isArray(right)) {
    return (
      Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((item, index) => sameSheet(item, right[index]))
    );
  }
  if (isPlainObject(left) && isPlainObject(right)) {
    const keys = Object.keys(left);
    return (
      keys.length === Object.keys(right).length &&
      keys.every((key) => Object.hasOwn(right, key) && sameSheet(left[key], right[key]))
    );
  }
  return left === right;
}

export async function findRemoteUpdate({ store, clientKey }) {
  const pending = new Set(await store.getMeta(META.remote, []));
  if (pending.size === 0) return null;
  const duplicates = await store.getMeta(META.duplicates, []);
  if (duplicates.some((entry) => entry.clientKey === clientKey)) return null;
  const record = (await store.listCharacters()).find(
    (candidate) =>
      candidate.clientKey === clientKey && !candidate.deleted && pending.has(candidate.id)
  );
  if (!record) return null;
  if ((record.schemaVersion ?? 1) > SUPPORTED_SCHEMA_VERSION) return null;
  let sheet = record.data;
  for (const op of await store.listOps({ characterId: record.id })) {
    try {
      sheet = applyPatch(sheet, op.patch);
    } catch (error) {
      if (error instanceof PatchError) return null;
      throw error;
    }
  }
  return { characterId: record.id, clientKey, version: record.baseVersion, sheet };
}

export async function acknowledgeRemote(store, characterId) {
  const pending = new Set(await store.getMeta(META.remote, []));
  if (!pending.delete(characterId)) return;
  await store.setMeta(META.remote, [...pending]);
}
