const DB_NAME = "character-sheet-portraits";
const STORE = "portraits";
export const MAX_PORTRAIT_BYTES = 12 * 1024 * 1024;
const memory = new Map();

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("indexeddb-unavailable"));
      return;
    }
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function withStore(mode, action) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, mode);
    const result = action(transaction.objectStore(STORE));
    transaction.oncomplete = () => { db.close(); resolve(result?.result ?? null); };
    transaction.onerror = () => { db.close(); reject(transaction.error); };
  }));
}

export async function savePortrait(characterId, file) {
  if (!file || file.size > MAX_PORTRAIT_BYTES) return { ok: false, reason: "too-large" };
  const record = { blob: file, name: String(file.name ?? ""), type: String(file.type ?? "") };
  try {
    await withStore("readwrite", (store) => store.put(record, characterId));
  } catch {
    memory.set(characterId, record);
  }
  return { ok: true };
}

export async function loadPortrait(characterId) {
  try {
    const record = await withStore("readonly", (store) => store.get(characterId));
    return record ?? memory.get(characterId) ?? null;
  } catch {
    return memory.get(characterId) ?? null;
  }
}

export async function deletePortrait(characterId) {
  memory.delete(characterId);
  try {
    await withStore("readwrite", (store) => store.delete(characterId));
  } catch {
    /* IndexedDB недоступен: запись была только в памяти. */
  }
}
