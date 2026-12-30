import { PatchError, applyPatch } from "./json-patch.js";
import { META } from "./meta.js";
import { sameSheet } from "./sheet-utils.js";

export { sameSheet };

export const SUPPORTED_SCHEMA_VERSION = 1;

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
