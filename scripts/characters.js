import { character as aurelia } from "../data/character.js";
import { sara } from "../data/sara.js";
import { edvin } from "../data/edvin.js";

export const CHARACTER_DESCRIPTORS = Object.freeze({
  aurelia: Object.freeze({
    id: "aurelia",
    defaults: aurelia,
    storageKey: "aurelia-character-sheet:v2",
    rulesetId: "bard-2014-swords",
    dataModule: "data/character.js",
    classModule: "bard",
    ui: Object.freeze({ shell: "legacy", theme: "wine-gold" }),
    capabilities: Object.freeze({
      battleConsole: false,
      techniques: false,
      spells: true,
      spellLibrary: true,
      infusions: false
    }),
    tabs: Object.freeze(["profile", "melee", "spells", "inventory", "lore", "spell-library"])
  }),
  "sara-velaris": Object.freeze({
    id: "sara-velaris",
    defaults: sara,
    storageKey: "character-sheet:sara-velaris:v1",
    rulesetId: "laserllama-alternate-monk-open-hand-snapshot-2026-10-29",
    dataModule: "data/sara.js",
    classModule: "monk",
    ui: Object.freeze({ shell: "sheet", theme: "teal-slate" }),
    capabilities: Object.freeze({
      battleConsole: true,
      techniques: true,
      spells: false,
      spellLibrary: false,
      infusions: false
    }),
    tabs: Object.freeze(["profile", "melee", "techniques", "inventory", "lore"])
  }),
  "edvin-kholt": Object.freeze({
    id: "edvin-kholt",
    defaults: edvin,
    storageKey: "character-sheet:edvin-kholt:v1",
    rulesetId: "artificer-armorer-2014",
    dataModule: "data/edvin.js",
    classModule: "artificer",
    ui: Object.freeze({ shell: "sheet", theme: "teal-slate" }),
    capabilities: Object.freeze({
      battleConsole: false,
      techniques: false,
      spells: true,
      spellLibrary: true,
      infusions: true
    }),
    tabs: Object.freeze(["profile", "melee", "spells", "inventory", "lore", "spell-library", "infusions"])
  })
});

export const APP_PREFERENCES_KEY = "character-sheet:app:v1";

export function getCharacterDescriptor(characterId) {
  return CHARACTER_DESCRIPTORS[characterId] ?? null;
}

export function hasCapability(characterId, capability) {
  const descriptor = typeof characterId === "string"
    ? getCharacterDescriptor(characterId)
    : characterId;
  return Boolean(descriptor?.capabilities?.[capability]);
}

export function getClassModule(characterId) {
  const descriptor = typeof characterId === "string"
    ? getCharacterDescriptor(characterId)
    : characterId;
  return descriptor?.classModule ?? null;
}

export function usesSheetShell(characterId, shell) {
  const descriptor = typeof characterId === "string"
    ? getCharacterDescriptor(characterId)
    : characterId;
  const currentShell = descriptor?.ui?.shell === "sheet"
    ? "sheet"
    : "legacy";
  if (shell === undefined) return currentShell === "sheet";
  if (shell === "legacy" || shell === "classic") return currentShell === "legacy";
  if (shell === "sheet" || shell === "sara") return currentShell === "sheet";
  return false;
}
