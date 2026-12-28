import {
  getCharacterDescriptor,
  listCharacterDescriptors,
  registerCharacterDescriptor,
  validateDescriptor,
} from "./characters.js";
import { CHARACTER_MANIFEST } from "./character-manifest.js";
import { THEME_IDS } from "./themes.js";

const manifestEntries = new Map();
const pendingLoads = new Map();

export function validateManifestEntry(entry) {
  if (!entry || typeof entry !== "object") return ["Manifest entry must be an object."];
  const problems = [];
  for (const key of ["id", "title", "subtitle"]) {
    if (typeof entry[key] !== "string" || !entry[key]) {
      problems.push(`Manifest entry field is missing: ${key}.`);
    }
  }
  if (typeof entry.load !== "function") problems.push("Manifest entry load() is missing.");
  if (!entry.descriptor || typeof entry.descriptor !== "object") {
    problems.push("Manifest entry descriptor is missing.");
  } else {
    problems.push(...validateDescriptor({
      ...entry.descriptor,
      id: entry.id,
      defaults: { profile: { id: entry.id } },
    }));
    if (!THEME_IDS.includes(entry.descriptor.ui?.theme)) {
      problems.push(`Unknown theme: ${entry.descriptor.ui?.theme ?? "missing"}.`);
    }
  }
  if (entry.level !== undefined && entry.level !== null &&
      !(Number.isInteger(entry.level) && entry.level >= 1 && entry.level <= 20)) {
    problems.push("Manifest entry level must be an integer from 1 to 20.");
  }
  if (entry.media !== undefined && entry.media !== null) {
    const media = entry.media;
    if (typeof media !== "object" || Array.isArray(media) ||
        typeof media.src !== "string" || !media.src) {
      problems.push("Manifest entry media needs a string src.");
    } else {
      for (const key of ["poster", "type", "alt"]) {
        if (media[key] !== undefined && typeof media[key] !== "string") {
          problems.push(`Manifest entry media ${key} must be a string.`);
        }
      }
    }
  }
  return problems;
}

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
  const problems = validateManifestEntry(entry);
  if (problems.length) {
    throw new Error(`Invalid manifest entry ${entry.id}: ${problems.join(" ")}`);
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

export function getManifestDescriptor(characterId) {
  const entry = manifestEntries.get(characterId);
  return entry ? { ...entry.descriptor, id: entry.id } : null;
}

export function listCharacterChoices() {
  const choices = listCharacterDescriptors().map((descriptor) => ({
    id: descriptor.id,
    title: descriptor.defaults.profile.name,
    subtitle: `${descriptor.defaults.profile.className} · ${descriptor.defaults.profile.subclass}`,
  }));
  for (const entry of manifestEntries.values()) {
    if (choices.some((choice) => choice.id === entry.id)) continue;
    choices.push({
      id: entry.id,
      title: entry.title,
      subtitle: entry.subtitle,
      level: entry.level ?? null,
      media: entry.media ?? null,
      classModule: entry.descriptor.classModule ?? null,
    });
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
