export const DB_NAME = "aurelia-sync";
export const DB_VERSION = 1;
export const STORES = Object.freeze({ characters: "characters", ops: "ops", meta: "meta" });
export const MAX_PATCH_OPS = 200;

const PATCH_OPS = new Set(["add", "replace", "remove"]);

function isUiPath(path) {
  return path === "/ui" || path.startsWith("/ui/");
}

export function validatePatch(patch) {
  if (!Array.isArray(patch) || patch.length === 0) {
    throw new TypeError("patch must be a non-empty array");
  }
  if (patch.length > MAX_PATCH_OPS) {
    throw new RangeError(`patch has more than ${MAX_PATCH_OPS} operations`);
  }
  for (const entry of patch) {
    if (entry === null || typeof entry !== "object") {
      throw new TypeError("patch entry must be an object");
    }
    if (!PATCH_OPS.has(entry.op)) {
      throw new TypeError(`unsupported patch op: ${String(entry.op)}`);
    }
    if (typeof entry.path !== "string" || !entry.path.startsWith("/")) {
      throw new TypeError("patch path must be a JSON Pointer starting with /");
    }
    if (isUiPath(entry.path)) {
      throw new TypeError("patch must not touch /ui");
    }
    if (entry.op !== "remove" && !Object.hasOwn(entry, "value")) {
      throw new TypeError(`patch op ${entry.op} requires a value`);
    }
  }
  return patch;
}

export function createOp({
  characterId,
  baseVersion,
  patch,
  opId = globalThis.crypto.randomUUID(),
  createdAt = Date.now()
}) {
  if (typeof characterId !== "string" || characterId === "") {
    throw new TypeError("characterId must be a non-empty string");
  }
  if (!Number.isInteger(baseVersion) || baseVersion < 0) {
    throw new TypeError("baseVersion must be a non-negative integer");
  }
  validatePatch(patch);
  return { opId, characterId, baseVersion, patch: structuredClone(patch), createdAt };
}

export function normalizeCharacterRecord(input) {
  const {
    id,
    clientKey = null,
    name = "",
    schemaVersion = 1,
    data,
    baseVersion = 0,
    dirty = false,
    deleted = false,
    updatedAt = Date.now()
  } = input ?? {};
  if (typeof id !== "string" || id === "") {
    throw new TypeError("character id must be a non-empty string");
  }
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    throw new TypeError("character data must be an object");
  }
  if (Object.hasOwn(data, "ui")) {
    throw new TypeError("character data must not contain ui");
  }
  if (!Number.isInteger(baseVersion) || baseVersion < 0) {
    throw new TypeError("baseVersion must be a non-negative integer");
  }
  return {
    id,
    clientKey,
    name,
    schemaVersion,
    data: structuredClone(data),
    baseVersion,
    dirty: Boolean(dirty),
    deleted: Boolean(deleted),
    updatedAt
  };
}

function asPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function transact(db, storeNames, mode, work) {
  const tx = db.transaction(storeNames, mode);
  const done = new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("transaction aborted"));
  });
  done.catch(() => undefined);
  let result;
  try {
    result = await work(tx);
  } catch (error) {
    try {
      tx.abort();
    } catch {
      // the transaction already finished
    }
    throw error;
  }
  await done;
  return result;
}

function enqueue(tx, opInput) {
  const op = createOp(opInput);
  return asPromise(tx.objectStore(STORES.ops).add(op)).then(
    (seq) => ({ ...op, seq }),
    (error) => {
      if (error?.name === "ConstraintError") {
        throw new Error(`op ${op.opId} is already queued`, { cause: error });
      }
      throw error;
    }
  );
}

export function deleteLocalStore({ indexedDB = globalThis.indexedDB, name = DB_NAME } = {}) {
  if (!indexedDB) return Promise.reject(new Error("IndexedDB is not available"));
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("deleteDatabase is blocked by an open connection"));
  });
}

export async function openLocalStore({ indexedDB = globalThis.indexedDB, name = DB_NAME } = {}) {
  if (!indexedDB) throw new Error("IndexedDB is not available");
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open(name, DB_VERSION);
    request.onupgradeneeded = () => {
      const upgrade = request.result;
      const characters = upgrade.createObjectStore(STORES.characters, { keyPath: "id" });
      characters.createIndex("byClientKey", "clientKey", { unique: true });
      const ops = upgrade.createObjectStore(STORES.ops, { keyPath: "seq", autoIncrement: true });
      ops.createIndex("byOpId", "opId", { unique: true });
      ops.createIndex("byCharacter", "characterId", { unique: false });
      upgrade.createObjectStore(STORES.meta, { keyPath: "key" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("opening the database is blocked"));
  });

  return {
    async putCharacter(record) {
      const normalized = normalizeCharacterRecord(record);
      await transact(db, [STORES.characters], "readwrite", (tx) =>
        asPromise(tx.objectStore(STORES.characters).put(normalized))
      );
      return normalized;
    },

    getCharacter(id) {
      return transact(db, [STORES.characters], "readonly", (tx) =>
        asPromise(tx.objectStore(STORES.characters).get(id))
      );
    },

    getCharacterByClientKey(clientKey) {
      return transact(db, [STORES.characters], "readonly", (tx) =>
        asPromise(tx.objectStore(STORES.characters).index("byClientKey").get(clientKey))
      );
    },

    async listCharacters({ includeDeleted = false } = {}) {
      const all = await transact(db, [STORES.characters], "readonly", (tx) =>
        asPromise(tx.objectStore(STORES.characters).getAll())
      );
      return all
        .filter((record) => includeDeleted || !record.deleted)
        .sort((left, right) => right.updatedAt - left.updatedAt || left.id.localeCompare(right.id));
    },

    async removeCharacter(id) {
      await transact(db, [STORES.characters, STORES.ops], "readwrite", async (tx) => {
        const opsStore = tx.objectStore(STORES.ops);
        const keys = await asPromise(opsStore.index("byCharacter").getAllKeys(id));
        for (const key of keys) await asPromise(opsStore.delete(key));
        await asPromise(tx.objectStore(STORES.characters).delete(id));
      });
    },

    enqueueOp(opInput) {
      return transact(db, [STORES.ops], "readwrite", (tx) => enqueue(tx, opInput));
    },

    async commitLocalChange(record, opInput) {
      const normalized = normalizeCharacterRecord({ ...record, dirty: true });
      return transact(db, [STORES.characters, STORES.ops], "readwrite", async (tx) => {
        await asPromise(tx.objectStore(STORES.characters).put(normalized));
        const op = await enqueue(tx, opInput);
        return { character: normalized, op };
      });
    },

    async listOps({ characterId } = {}) {
      const all = await transact(db, [STORES.ops], "readonly", (tx) =>
        asPromise(tx.objectStore(STORES.ops).getAll())
      );
      return all
        .filter((op) => characterId === undefined || op.characterId === characterId)
        .sort((left, right) => left.seq - right.seq);
    },

    async removeOps(opIds) {
      await transact(db, [STORES.ops], "readwrite", async (tx) => {
        const index = tx.objectStore(STORES.ops).index("byOpId");
        for (const opId of opIds) {
          const key = await asPromise(index.getKey(opId));
          if (key !== undefined) await asPromise(tx.objectStore(STORES.ops).delete(key));
        }
      });
    },

    async clearSyncData({ keepMeta = [] } = {}) {
      await transact(db, [STORES.characters, STORES.ops, STORES.meta], "readwrite", async (tx) => {
        const metaStore = tx.objectStore(STORES.meta);
        const kept = [];
        for (const key of keepMeta) {
          const row = await asPromise(metaStore.get(key));
          if (row) kept.push(row);
        }
        await asPromise(tx.objectStore(STORES.characters).clear());
        await asPromise(tx.objectStore(STORES.ops).clear());
        await asPromise(metaStore.clear());
        for (const row of kept) await asPromise(metaStore.put(row));
      });
    },

    async getMeta(key, fallback = null) {
      const row = await transact(db, [STORES.meta], "readonly", (tx) =>
        asPromise(tx.objectStore(STORES.meta).get(key))
      );
      return row ? row.value : fallback;
    },

    async setMeta(key, value) {
      await transact(db, [STORES.meta], "readwrite", (tx) =>
        asPromise(tx.objectStore(STORES.meta).put({ key, value }))
      );
    },

    close() {
      db.close();
    }
  };
}
