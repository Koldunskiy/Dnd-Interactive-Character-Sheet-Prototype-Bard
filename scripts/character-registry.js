import {
  getCharacterDescriptor,
  listCharacterDescriptors,
  registerCharacterDescriptor,
} from "./characters.js";
import { CHARACTER_MANIFEST } from "./character-manifest.js";

const manifestEntries = new Map();
const pendingLoads = new Map();

export function registerManifestEntry(entry) {
  for (const key of ["id", "title", "subtitle"]) {
    if (typeof entry?.[key] !== "string" || !entry[key]) {
      throw new Error(`Manifest entry field is missing: ${key}.`);
    }
  }
  if (typeof entry.load !== "function") {
    throw new Error(`Manifest entry load() is missing: ${entry.id}.`);
  }
  if (!entry.descriptor || typeof entry.descriptor !== "object") {
    throw new Error(`Manifest entry descriptor is missing: ${entry.id}.`);
  }
  if (manifestEntries.has(entry.id) || getCharacterDescriptor(entry.id)) {
    throw new Error(`Character is already registered: ${entry.id}.`);
  }
  manifestEntries.set(entry.id, Object.freeze({ ...entry }));
}

export function unregisterManifestEntry(characterId) {
  pendingLoads.delete(characterId);
  return manifestEntries.delete(characterId);
}

export function listCharacterChoices() {
  const choices = listCharacterDescriptors().map((descriptor) => ({
    id: descriptor.id,
    title: descriptor.defaults.profile.name,
    subtitle: `${descriptor.defaults.profile.className} · ${descriptor.defaults.profile.subclass}`,
  }));
  for (const entry of manifestEntries.values()) {
    if (choices.some((choice) => choice.id === entry.id)) continue;
    choices.push({ id: entry.id, title: entry.title, subtitle: entry.subtitle });
  }
  return choices;
}

export async function ensureCharacterLoaded(characterId) {
  const existing = getCharacterDescriptor(characterId);
  if (existing) return existing;
  const entry = manifestEntries.get(characterId);
  if (!entry) return null;
  if (!pendingLoads.has(characterId)) {
    const pending = (async () => {
      const module = await entry.load();
      const defaults = module?.[entry.exportName ?? "default"];
      if (!defaults || typeof defaults !== "object") {
        throw new Error(`Character data export is missing: ${entry.id}.`);
      }
      return registerCharacterDescriptor({ ...entry.descriptor, id: entry.id, defaults });
    })();
    pendingLoads.set(characterId, pending);
    pending.catch(() => pendingLoads.delete(characterId));
  }
  return pendingLoads.get(characterId);
}

for (const entry of CHARACTER_MANIFEST) registerManifestEntry(entry);
