import test from "node:test";
import assert from "node:assert/strict";

import { character as aurelia } from "../../data/character.js";
import {
  registerCharacterDescriptor,
  unregisterCharacterDescriptor,
  validateDescriptor,
} from "../../scripts/characters.js";
import { getClassDefinition, getClassResources } from "../../scripts/classes/registry.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import {
  loadCharacterState,
  normalizeCharacterState,
  saveCharacterState,
} from "../../scripts/storage.js";

const ID = "ruleset-test-generic";

function createStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
}

function createData() {
  const data = structuredClone(aurelia);
  data.profile.id = ID;
  data.profile.name = "Тестовый универсал";
  data.profile.className = "Воин";
  data.profile.rulesetId = "generic-2014";
  data.schemaVersion = 1;
  return data;
}

function createDescriptor(data = createData()) {
  return {
    id: ID,
    defaults: data,
    storageKey: `character-sheet:${ID}:v1`,
    rulesetId: "generic-2014",
    dataModule: `data/${ID}.js`,
    classModule: "generic",
    ui: { shell: "sheet", theme: "steel-brass" },
    capabilities: {
      battleConsole: false,
      techniques: false,
      spells: false,
      spellLibrary: false,
      infusions: false,
    },
    tabs: ["profile", "melee", "inventory", "lore"],
    persistence: { validator: "generic", schemaVersion: 1 },
  };
}

test("a valid generic descriptor has no problems", () => {
  assert.deepEqual(validateDescriptor(createDescriptor()), []);
});

test("descriptor validation rejects an unknown ruleset", () => {
  const problems = validateDescriptor({ ...createDescriptor(), rulesetId: "future-ruleset" });
  assert.match(problems.join(" "), /Ruleset is not registered: future-ruleset\./);
});

test("descriptor validation rejects defaults whose profile ruleset differs from the descriptor", () => {
  const data = createData();
  data.profile.rulesetId = "bard-2014-swords";
  const problems = validateDescriptor(createDescriptor(data));
  assert.match(problems.join(" "), /defaults profile\.rulesetId must equal descriptor\.rulesetId/);
});

test("the generic class module exists and has no resources", () => {
  assert.ok(getClassDefinition("generic"));
  const data = createData();
  assert.deepEqual(getClassResources("generic", data, getDerivedStats(data)), []);
});

test("a generic character registers, derives and persists", () => {
  const descriptor = registerCharacterDescriptor(createDescriptor());
  try {
    const state = normalizeCharacterState(descriptor.defaults);
    const derived = getDerivedStats(structuredClone(state));
    assert.equal(derived.bardicInspiration, null);
    const storage = createStorage();
    const saved = saveCharacterState(state, descriptor, { storage });
    assert.equal(saved.ok, true, saved.error?.message);
    assert.equal(loadCharacterState(descriptor, { storage }).status, "loaded");
  } finally {
    unregisterCharacterDescriptor(ID);
  }
});
