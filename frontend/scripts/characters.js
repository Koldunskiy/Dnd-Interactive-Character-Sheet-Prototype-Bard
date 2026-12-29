import { character as aurelia } from "../data/character.js";
import { sara } from "../data/sara.js";
import { edvin } from "../data/edvin.js";
import { getClassDefinition } from "./classes/registry.js";
import { isKnownRulesetId } from "./rules/ruleset-catalog.js";

export const CHARACTER_DESCRIPTORS = Object.freeze({
  aurelia: Object.freeze({
    id: "aurelia",
    defaults: aurelia,
    storageKey: "aurelia-character-sheet:v2",
    rulesetId: "bard-2014-swords",
    dataModule: "data/character.js",
    classModule: "bard",
    persistence: Object.freeze({ validator: "legacy-aurelia", schemaVersion: 1 }),
    ui: Object.freeze({ shell: "sheet", theme: "wine-gold" }),
    capabilities: Object.freeze({
      battleConsole: true,
      techniques: false,
      spells: true,
      spellLibrary: true,
      infusions: false
    }),
    tabs: Object.freeze(["profile", "sheet", "melee", "spells", "inventory", "lore", "spell-library"])
  }),
  "sara-velaris": Object.freeze({
    id: "sara-velaris",
    defaults: sara,
    storageKey: "character-sheet:sara-velaris:v1",
    rulesetId: "laserllama-alternate-monk-open-hand-snapshot-2026-10-29",
    dataModule: "data/sara.js",
    classModule: "monk",
    persistence: Object.freeze({ validator: "legacy-monk", schemaVersion: 1 }),
    ui: Object.freeze({ shell: "sheet", theme: "teal-slate" }),
    capabilities: Object.freeze({
      battleConsole: true,
      techniques: true,
      spells: false,
      spellLibrary: false,
      infusions: false
    }),
    tabs: Object.freeze(["profile", "sheet", "melee", "techniques", "inventory", "lore", "technique-book"])
  }),
  "edvin-kholt": Object.freeze({
    id: "edvin-kholt",
    defaults: edvin,
    storageKey: "character-sheet:edvin-kholt:v1",
    rulesetId: "artificer-armorer-2014",
    dataModule: "data/edvin.js",
    classModule: "artificer",
    persistence: Object.freeze({ validator: "legacy-artificer", schemaVersion: 1 }),
    ui: Object.freeze({ shell: "sheet", theme: "steel-brass" }),
    capabilities: Object.freeze({
      battleConsole: true,
      techniques: false,
      spells: true,
      spellLibrary: true,
      infusions: true
    }),
    tabs: Object.freeze(["profile", "sheet", "melee", "spells", "inventory", "lore", "spell-library", "infusions"])
  })
});

export const APP_PREFERENCES_KEY = "character-sheet:app:v1";

export const TAB_CATALOG = Object.freeze([
  "profile",
  "sheet",
  "melee",
  "techniques",
  "spells",
  "inventory",
  "lore",
  "spell-library",
  "technique-book",
  "infusions",
]);

const TAB_REQUIRED_CAPABILITY = Object.freeze({
  techniques: "techniques",
  "technique-book": "techniques",
  spells: "spells",
  "spell-library": "spellLibrary",
  infusions: "infusions",
});

const CAPABILITY_KEYS = Object.freeze([
  "battleConsole",
  "techniques",
  "spells",
  "spellLibrary",
  "infusions",
]);

const registeredDescriptors = new Map();

export function validateDescriptor(descriptor) {
  const problems = [];
  if (!descriptor || typeof descriptor !== "object") return ["Descriptor must be an object."];
  for (const key of ["id", "storageKey", "rulesetId", "dataModule", "classModule"]) {
    if (typeof descriptor[key] !== "string" || !descriptor[key]) {
      problems.push(`Descriptor field is missing: ${key}.`);
    }
  }
  if (typeof descriptor.classModule === "string" && !getClassDefinition(descriptor.classModule)) {
    problems.push(`Class module is not registered: ${descriptor.classModule}.`);
  }
  if (typeof descriptor.rulesetId === "string" && descriptor.rulesetId &&
      !isKnownRulesetId(descriptor.rulesetId)) {
    problems.push(`Ruleset is not registered: ${descriptor.rulesetId}.`);
  }
  if (!descriptor.defaults || typeof descriptor.defaults !== "object") {
    problems.push("Descriptor defaults are missing.");
  } else {
    if (descriptor.defaults.profile?.id !== descriptor.id) {
      problems.push("Descriptor defaults profile.id must equal descriptor.id.");
    }
    if (descriptor.defaults.profile?.rulesetId != null &&
        descriptor.defaults.profile.rulesetId !== descriptor.rulesetId) {
      problems.push("Descriptor defaults profile.rulesetId must equal descriptor.rulesetId.");
    }
  }
  if (descriptor.ui?.shell !== "sheet" && descriptor.ui?.shell !== "legacy") {
    problems.push("Descriptor ui.shell must be \"sheet\" or \"legacy\".");
  }
  if (typeof descriptor.ui?.theme !== "string" || !descriptor.ui.theme) {
    problems.push("Descriptor ui.theme is missing.");
  }
  for (const key of CAPABILITY_KEYS) {
    if (typeof descriptor.capabilities?.[key] !== "boolean") {
      problems.push(`Descriptor capability must be boolean: ${key}.`);
    }
  }
  if (typeof descriptor.persistence?.validator !== "string" ||
      !Number.isInteger(descriptor.persistence?.schemaVersion)) {
    problems.push("Descriptor persistence needs validator and integer schemaVersion.");
  }
  const tabs = Array.isArray(descriptor.tabs) ? descriptor.tabs : [];
  if (!tabs.length || tabs[0] !== "profile") problems.push("Descriptor tabs must start with profile.");
  for (const tab of tabs) {
    if (!TAB_CATALOG.includes(tab)) problems.push(`Unknown tab: ${tab}.`);
    const capability = TAB_REQUIRED_CAPABILITY[tab];
    if (capability && descriptor.capabilities?.[capability] !== true) {
      problems.push(`Tab ${tab} requires capability ${capability}.`);
    }
  }
  for (const [tab, capability] of Object.entries(TAB_REQUIRED_CAPABILITY)) {
    if (descriptor.capabilities?.[capability] === true && !tabs.includes(tab)) {
      problems.push(`Capability ${capability} requires tab ${tab}.`);
    }
  }
  return problems;
}

export function registerCharacterDescriptor(descriptor) {
  const problems = validateDescriptor(descriptor);
  if (problems.length) throw new Error(`Invalid character descriptor: ${problems.join(" ")}`);
  if (CHARACTER_DESCRIPTORS[descriptor.id] || registeredDescriptors.has(descriptor.id)) {
    throw new Error(`Character is already registered: ${descriptor.id}.`);
  }
  const storageKeys = listCharacterDescriptors().map((entry) => entry.storageKey);
  if (storageKeys.includes(descriptor.storageKey)) {
    throw new Error(`Storage key is already used: ${descriptor.storageKey}.`);
  }
  registeredDescriptors.set(descriptor.id, Object.freeze({ ...descriptor }));
  return registeredDescriptors.get(descriptor.id);
}

export function unregisterCharacterDescriptor(characterId) {
  return registeredDescriptors.delete(characterId);
}

export function listCharacterDescriptors() {
  return [...Object.values(CHARACTER_DESCRIPTORS), ...registeredDescriptors.values()];
}

export function getCharacterDescriptor(characterId) {
  return CHARACTER_DESCRIPTORS[characterId] ?? registeredDescriptors.get(characterId) ?? null;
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
  if (shell === "legacy") return currentShell === "legacy";
  if (shell === "sheet") return currentShell === "sheet";
  return false;
}
