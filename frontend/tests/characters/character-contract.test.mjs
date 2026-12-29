import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import {
  CHARACTER_DESCRIPTORS,
  hasCapability,
  getClassModule,
  getCharacterDescriptor,
  usesSheetShell,
} from "../../scripts/characters.js";

test("character descriptor contract is consistent for every registered character", () => {
  for (const descriptor of Object.values(CHARACTER_DESCRIPTORS)) {
    assert.equal(typeof descriptor.id, "string");
    assert.equal(descriptor.id.length > 0, true);
    assert.equal(getCharacterDescriptor(descriptor.id), descriptor);
    assert.equal(descriptor.defaults.profile.id, descriptor.id);
    assert.equal(descriptor.defaults.profile.rulesetId ?? descriptor.rulesetId, descriptor.rulesetId);
    assert.equal(typeof descriptor.storageKey, "string");
    assert.equal(descriptor.storageKey.length > 0, true);
    assert.equal(typeof descriptor.dataModule, "string");
    assert.equal(typeof descriptor.classModule, "string");
    assert.ok(descriptor.ui && typeof descriptor.ui.shell === "string");
    assert.ok(descriptor.capabilities && typeof descriptor.capabilities === "object");
    assert.equal(getClassModule(descriptor.id), descriptor.classModule);
    assert.equal(usesSheetShell(descriptor.id, descriptor.ui.shell), true);
    for (const capability of Object.keys(descriptor.capabilities)) {
      assert.equal(hasCapability(descriptor.id, capability), descriptor.capabilities[capability]);
    }
    assert.ok(Array.isArray(descriptor.tabs));
    assert.equal(new Set(descriptor.tabs).size, descriptor.tabs.length);
  }

  assert.equal(Object.keys(CHARACTER_DESCRIPTORS).length, 3);
  assert.deepEqual(CHARACTER_DESCRIPTORS.aurelia.ui, {
    shell: "sheet",
    theme: "wine-gold",
  });
  for (const descriptor of Object.values(CHARACTER_DESCRIPTORS)) {
    const tabs = new Set(descriptor.tabs);
    assert.equal(descriptor.capabilities.techniques, tabs.has("techniques"));
    assert.equal(descriptor.capabilities.techniques, tabs.has("technique-book"));
    assert.equal(descriptor.capabilities.spells, tabs.has("spells"));
    assert.equal(descriptor.capabilities.spellLibrary, tabs.has("spell-library"));
    assert.equal(descriptor.capabilities.infusions, tabs.has("infusions"));
  }
  assert.deepEqual(CHARACTER_DESCRIPTORS["sara-velaris"].ui, {
    shell: "sheet",
    theme: "teal-slate",
  });
  assert.deepEqual(CHARACTER_DESCRIPTORS.aurelia.capabilities, {
    battleConsole: true,
    techniques: false,
    spells: true,
    spellLibrary: true,
    infusions: false,
  });
  assert.deepEqual(CHARACTER_DESCRIPTORS["sara-velaris"].capabilities, {
    battleConsole: true,
    techniques: true,
    spells: false,
    spellLibrary: false,
    infusions: false,
  });
  assert.equal(CHARACTER_DESCRIPTORS["edvin-kholt"].storageKey, "character-sheet:edvin-kholt:v1");
  assert.equal(CHARACTER_DESCRIPTORS["edvin-kholt"].rulesetId, "artificer-armorer-2014");
  assert.equal(CHARACTER_DESCRIPTORS["edvin-kholt"].dataModule, "data/edvin.js");
  assert.equal(CHARACTER_DESCRIPTORS["edvin-kholt"].classModule, "artificer");
  assert.deepEqual(CHARACTER_DESCRIPTORS["edvin-kholt"].ui, {
    shell: "sheet",
    theme: "steel-brass",
  });
  assert.deepEqual(CHARACTER_DESCRIPTORS["edvin-kholt"].capabilities, {
    battleConsole: true,
    techniques: false,
    spells: true,
    spellLibrary: true,
    infusions: true,
  });
  assert.deepEqual(CHARACTER_DESCRIPTORS["edvin-kholt"].tabs, [
    "profile", "sheet", "melee", "spells", "inventory", "lore", "spell-library", "infusions",
  ]);
  assert.equal(getCharacterDescriptor("missing-character"), null);
});

test("descriptor data modules are present in the runtime manifest", async () => {
  const manifest = await readFile(
    new URL("../../tools/prepare-web.mjs", import.meta.url),
    "utf8",
  );
  for (const descriptor of Object.values(CHARACTER_DESCRIPTORS)) {
    const runtimePath = descriptor.dataModule;
    assert.match(manifest, new RegExp(`"${runtimePath.replaceAll(".", "\\.")}"`));
  }
});
