import test from "node:test";
import assert from "node:assert/strict";

import { character as aurelia } from "../../data/character.js";
import {
  CHARACTER_DESCRIPTORS,
  getCharacterDescriptor,
  listCharacterDescriptors,
  registerCharacterDescriptor,
  unregisterCharacterDescriptor,
  validateDescriptor,
} from "../../scripts/characters.js";
import {
  ensureCharacterLoaded,
  listCharacterChoices,
  registerManifestEntry,
  unregisterManifestEntry,
} from "../../scripts/character-registry.js";
import {
  loadCharacterState,
  normalizeCharacterState,
  saveCharacterState,
} from "../../scripts/storage.js";

function createStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
}

function createFourthCharacterData() {
  const data = structuredClone(aurelia);
  data.profile.id = "registry-test-bard";
  data.profile.name = "Тестовый бард";
  data.profile.rulesetId = "bard-2014-swords";
  data.schemaVersion = 1;
  return data;
}

function createDescriptorFields() {
  return {
    storageKey: "character-sheet:registry-test-bard:v1",
    rulesetId: "bard-2014-swords",
    dataModule: "data/registry-test-bard.js",
    classModule: "bard",
    ui: { shell: "sheet", theme: "wine-gold" },
    capabilities: {
      battleConsole: false,
      techniques: false,
      spells: true,
      spellLibrary: true,
      infusions: false,
    },
    tabs: ["profile", "melee", "spells", "inventory", "lore", "spell-library"],
    persistence: { validator: "generic", schemaVersion: 1 },
  };
}

test("built-in descriptors satisfy the descriptor contract", () => {
  for (const descriptor of Object.values(CHARACTER_DESCRIPTORS)) {
    assert.deepEqual(validateDescriptor(descriptor), [], descriptor.id);
  }
});

test("descriptor validation rejects unknown tabs, missing capabilities and unknown classes", () => {
  const data = createFourthCharacterData();
  const base = { ...createDescriptorFields(), id: data.profile.id, defaults: data };
  assert.match(validateDescriptor({ ...base, tabs: ["profile", "unknown-tab"] }).join(" "), /Unknown tab/);
  assert.match(validateDescriptor({ ...base, tabs: ["profile", "techniques"] }).join(" "), /requires capability techniques/);
  assert.match(validateDescriptor({ ...base, tabs: ["profile"] }).join(" "), /requires tab spells/);
  assert.match(validateDescriptor({ ...base, classModule: "no-such-class" }).join(" "), /not registered/);
  assert.match(validateDescriptor({ ...base, persistence: undefined }).join(" "), /persistence/);
});

test("a fourth character loads lazily from the manifest and persists through the generic validator", async () => {
  const data = createFourthCharacterData();
  registerManifestEntry({
    id: data.profile.id,
    title: data.profile.name,
    subtitle: "Бард · Тест",
    exportName: "fourth",
    load: async () => ({ fourth: data }),
    descriptor: createDescriptorFields(),
  });
  try {
    assert.equal(getCharacterDescriptor(data.profile.id), null);
    assert.ok(listCharacterChoices().some((choice) => choice.id === data.profile.id));
    const descriptor = await ensureCharacterLoaded(data.profile.id);
    assert.equal(descriptor.id, data.profile.id);
    assert.equal(await ensureCharacterLoaded(data.profile.id), descriptor);
    assert.ok(listCharacterDescriptors().includes(descriptor));

    const storage = createStorage();
    const state = normalizeCharacterState(descriptor.defaults);
    const saved = saveCharacterState(state, descriptor, { storage });
    assert.equal(saved.ok, true, saved.error?.message);
    const loaded = loadCharacterState(descriptor, { storage });
    assert.equal(loaded.status, "loaded");

    const broken = structuredClone(state);
    broken.schemaVersion = 7;
    assert.equal(saveCharacterState(broken, descriptor, { storage }).ok, false);
  } finally {
    unregisterCharacterDescriptor(data.profile.id);
    unregisterManifestEntry(data.profile.id);
  }
});

test("registering the same character or storage key twice fails", () => {
  const data = createFourthCharacterData();
  const descriptor = { ...createDescriptorFields(), id: data.profile.id, defaults: data };
  registerCharacterDescriptor(descriptor);
  try {
    assert.throws(() => registerCharacterDescriptor(descriptor), /already registered/);
    const other = structuredClone(data);
    other.profile.id = "registry-test-other";
    assert.throws(() => registerCharacterDescriptor({
      ...createDescriptorFields(), id: other.profile.id, defaults: other,
    }), /Storage key is already used/);
  } finally {
    unregisterCharacterDescriptor(data.profile.id);
  }
});

test("a manifest load failure is reported and can be retried", async () => {
  let calls = 0;
  registerManifestEntry({
    id: "registry-test-broken",
    title: "Сломанный",
    subtitle: "Тест",
    load: async () => {
      calls += 1;
      return {};
    },
    descriptor: createDescriptorFields(),
  });
  try {
    await assert.rejects(() => ensureCharacterLoaded("registry-test-broken"), /export is missing/);
    await assert.rejects(() => ensureCharacterLoaded("registry-test-broken"), /export is missing/);
    assert.equal(calls, 2);
  } finally {
    unregisterManifestEntry("registry-test-broken");
  }
});
