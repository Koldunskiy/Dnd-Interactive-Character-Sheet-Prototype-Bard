import { createOp, normalizeCharacterRecord } from "../../scripts/sync/local-store.js";

export function createMemoryStore() {
  const characters = new Map();
  const meta = new Map();
  let ops = [];
  let seq = 0;
  return {
    async putCharacter(record) {
      const normalized = normalizeCharacterRecord(record);
      const taken = [...characters.values()].some(
        (other) =>
          other.id !== normalized.id &&
          normalized.clientKey !== null &&
          other.clientKey === normalized.clientKey
      );
      if (taken) throw new Error("ConstraintError: byClientKey must be unique");
      characters.set(normalized.id, normalized);
      return structuredClone(normalized);
    },
    async getCharacter(id) {
      const record = characters.get(id);
      return record ? structuredClone(record) : undefined;
    },
    async listCharacters() {
      return [...characters.values()].map((record) => structuredClone(record));
    },
    async removeCharacter(id) {
      ops = ops.filter((op) => op.characterId !== id);
      characters.delete(id);
    },
    async enqueueOp(input) {
      seq += 1;
      const op = { ...createOp(input), seq };
      ops.push(op);
      return structuredClone(op);
    },
    async commitLocalChange(record, input) {
      const normalized = normalizeCharacterRecord({ ...record, dirty: true });
      characters.set(normalized.id, normalized);
      seq += 1;
      const op = { ...createOp(input), seq };
      ops.push(op);
      return { character: structuredClone(normalized), op: structuredClone(op) };
    },
    async listOps({ characterId } = {}) {
      return ops
        .filter((op) => characterId === undefined || op.characterId === characterId)
        .map((op) => structuredClone(op))
        .sort((left, right) => left.seq - right.seq);
    },
    async removeOps(opIds) {
      const drop = new Set(opIds);
      ops = ops.filter((op) => !drop.has(op.opId));
    },
    async clearSyncData({ keepMeta = [] } = {}) {
      const kept = keepMeta.filter((key) => meta.has(key)).map((key) => [key, meta.get(key)]);
      characters.clear();
      ops = [];
      meta.clear();
      for (const [key, value] of kept) meta.set(key, value);
    },
    async getMeta(key, fallback = null) {
      return meta.has(key) ? structuredClone(meta.get(key)) : fallback;
    },
    async setMeta(key, value) {
      meta.set(key, structuredClone(value));
    }
  };
}
