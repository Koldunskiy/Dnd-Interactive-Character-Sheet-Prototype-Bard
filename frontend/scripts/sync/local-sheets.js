import { ensureCharacterLoaded, listCharacterChoices } from "../character-registry.js";
import { loadCharacterState, mergeCharacterState } from "../storage.js";

function resolveStorage(storage) {
  try {
    return storage ?? globalThis.window?.localStorage ?? null;
  } catch {
    return null;
  }
}

export async function listLocalSheets({
  storage,
  listChoices = listCharacterChoices,
  ensureLoaded = ensureCharacterLoaded,
  loadState = loadCharacterState,
  merge = mergeCharacterState
} = {}) {
  const target = resolveStorage(storage);
  const result = { sheets: [], skipped: [] };
  if (!target) return { ...result, unavailable: true };
  for (const choice of listChoices()) {
    let descriptor;
    try {
      descriptor = await ensureLoaded(choice.id);
    } catch {
      result.skipped.push({ id: choice.id, reason: "load-failed" });
      continue;
    }
    if (!descriptor) {
      result.skipped.push({ id: choice.id, reason: "unknown" });
      continue;
    }
    const loaded = loadState(descriptor, { storage: target });
    if (loaded.status !== "loaded") {
      result.skipped.push({ id: choice.id, reason: loaded.status });
      continue;
    }
    try {
      result.sheets.push({ id: choice.id, state: merge(descriptor.defaults, loaded.state) });
    } catch {
      result.skipped.push({ id: choice.id, reason: "merge-failed" });
    }
  }
  return result;
}
