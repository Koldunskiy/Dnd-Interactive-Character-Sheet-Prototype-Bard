import test from "node:test";
import assert from "node:assert/strict";

import {
  CHARACTER_DESCRIPTORS,
  getCharacterDescriptor,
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
    assert.ok(Array.isArray(descriptor.tabs));
    assert.equal(new Set(descriptor.tabs).size, descriptor.tabs.length);
  }

  assert.equal(Object.keys(CHARACTER_DESCRIPTORS).length, 2);
  assert.equal(getCharacterDescriptor("missing-character"), null);
});
