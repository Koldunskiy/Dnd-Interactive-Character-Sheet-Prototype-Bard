import test from "node:test";
import assert from "node:assert/strict";

import { CHARACTER_DESCRIPTORS } from "../../scripts/characters.js";
import * as characterRegistry from "../../scripts/character-registry.js";
import { THEME_IDS } from "../../scripts/themes.js";

const { listCharacterChoices, registerManifestEntry, unregisterManifestEntry } = characterRegistry;
const ID = "manifest-contract-test";

function descriptorFields(overrides = {}) {
  return {
    storageKey: `character-sheet:${ID}:v1`,
    rulesetId: "generic-2014",
    dataModule: `data/${ID}.js`,
    classModule: "generic",
    ui: { shell: "sheet", theme: "teal-slate" },
    capabilities: {
      battleConsole: false,
      techniques: false,
      spells: false,
      spellLibrary: false,
      infusions: false,
    },
    tabs: ["profile", "melee", "inventory", "lore"],
    persistence: { validator: "generic", schemaVersion: 1 },
    ...overrides,
  };
}

function entry(overrides = {}) {
  return {
    id: ID,
    title: "Тест манифеста",
    subtitle: "Универсал",
    load: async () => ({}),
    descriptor: descriptorFields(),
    ...overrides,
  };
}

function validate(candidate) {
  assert.equal(typeof characterRegistry.validateManifestEntry, "function", "validateManifestEntry is exported");
  return characterRegistry.validateManifestEntry(candidate);
}

test("a valid entry with level and media has no problems", () => {
  assert.deepEqual(validate(entry({
    level: 5,
    media: { type: "video", src: "./assets/a.mp4", poster: "./assets/a.webp", alt: "x" },
  })), []);
  assert.deepEqual(validate(entry()), []);
  assert.deepEqual(validate(entry({ level: null, media: null })), []);
});

test("invalid entries report specific problems", () => {
  const cases = [
    [entry({ descriptor: descriptorFields({ ui: { shell: "sheet", theme: "neon" } }) }), /Unknown theme: neon\./],
    [entry({ descriptor: descriptorFields({ rulesetId: "future-ruleset" }) }), /Ruleset is not registered: future-ruleset\./],
    [entry({ descriptor: descriptorFields({ classModule: "no-such-class" }) }), /Class module is not registered/],
    [entry({ level: 0 }), /level must be an integer from 1 to 20/],
    [entry({ level: 21 }), /level must be an integer from 1 to 20/],
    [entry({ level: 1.5 }), /level must be an integer from 1 to 20/],
    [entry({ media: {} }), /media needs a string src/],
    [entry({ media: { src: "./a.webp", poster: 5 } }), /media poster must be a string/],
    [entry({ media: { src: "./a.webp", type: 5 } }), /media type must be a string/],
    [entry({ load: undefined }), /load\(\) is missing/],
    [entry({ descriptor: undefined }), /descriptor is missing/],
    [entry({ title: "" }), /field is missing: title/],
  ];
  for (const [candidate, pattern] of cases) {
    assert.match(validate(candidate).join(" "), pattern);
  }
  assert.deepEqual(validate(null), ["Manifest entry must be an object."]);
});

test("registerManifestEntry rejects an unknown theme and registers nothing", () => {
  try {
    assert.throws(
      () => registerManifestEntry(entry({
        descriptor: descriptorFields({ ui: { shell: "sheet", theme: "neon" } }),
      })),
      /Invalid manifest entry/,
    );
    assert.equal(listCharacterChoices().some((choice) => choice.id === ID), false);
  } finally {
    unregisterManifestEntry(ID);
  }
});

test("registerManifestEntry accepts a valid entry", () => {
  try {
    registerManifestEntry(entry({ level: 7 }));
    assert.ok(listCharacterChoices().some((choice) => choice.id === ID));
  } finally {
    unregisterManifestEntry(ID);
  }
});

test("built-in descriptors use known themes", () => {
  for (const descriptor of Object.values(CHARACTER_DESCRIPTORS)) {
    assert.ok(THEME_IDS.includes(descriptor.ui.theme), descriptor.id);
  }
});
