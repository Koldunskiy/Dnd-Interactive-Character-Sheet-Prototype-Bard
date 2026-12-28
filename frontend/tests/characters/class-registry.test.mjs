import test from "node:test";
import assert from "node:assert/strict";

import { character as aurelia } from "../../data/character.js";
import { edvin } from "../../data/edvin.js";
import { sara } from "../../data/sara.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import {
  clampClassState,
  getClassDefinition,
  getClassResources,
  listClassDefinitions,
  registerClassDefinition,
} from "../../scripts/classes/registry.js";
import { CHARACTER_DESCRIPTORS } from "../../scripts/characters.js";

test("every built-in class module has a registered definition", () => {
  for (const descriptor of Object.values(CHARACTER_DESCRIPTORS)) {
    assert.ok(getClassDefinition(descriptor.classModule), descriptor.classModule);
  }
  assert.deepEqual(listClassDefinitions().map((definition) => definition.id).sort(), ["artificer", "bard", "generic", "monk"]);
});

test("class definitions describe resources through one contract", () => {
  const bard = getClassResources("bard", aurelia, getDerivedStats(aurelia));
  assert.deepEqual(bard.map((resource) => [resource.id, resource.kind, resource.showInMelee, resource.showInHud]),
    [["bardicInspiration", "pips", true, true]]);

  const artificer = getClassResources("artificer", edvin, getDerivedStats(edvin));
  assert.deepEqual(artificer.map((resource) => [resource.id, resource.current, resource.max, resource.showInHud]), [
    ["flashOfGenius", 5, 5, true],
    ["defensiveField", 5, 5, true],
    ["spellStoringItem", 10, 10, false],
  ]);
  for (const resource of artificer) assert.equal(resource.control.deltaAttribute, "data-artificer-delta");

  const monk = getClassResources("monk", sara, getDerivedStats(sara));
  assert.deepEqual(monk.map((resource) => resource.id), ["ki", "practiced"]);
  assert.equal(monk.every((resource) => !resource.showInMelee && !resource.showInHud), true);
  assert.deepEqual(getClassResources("no-such-class", sara, {}), []);
});

test("the monk clamp keeps hp, ki and practiced values inside derived maximums", () => {
  const state = structuredClone(sara);
  const derived = getDerivedStats(state);
  state.combat.hp.current = derived.maxHitPoints + 50;
  state.combat.ki.current = derived.monk.kiMaximum + 9;
  state.combat.practiced.current = -3;
  clampClassState("monk", state, getDerivedStats);
  assert.equal(state.combat.hp.current, derived.maxHitPoints);
  assert.equal(state.combat.ki.current, derived.monk.kiMaximum);
  assert.equal(state.combat.practiced.current, 0);

  const bardState = structuredClone(aurelia);
  bardState.combat.hp.current = 99999;
  clampClassState("bard", bardState, () => { throw new Error("derived must not be computed"); });
  assert.equal(bardState.combat.hp.current, 99999);
});

test("class definitions are validated and cannot be registered twice", () => {
  assert.throws(() => registerClassDefinition({ id: "bard", resources: () => [] }), /already registered/);
  assert.throws(() => registerClassDefinition({ id: "x" }), /resources/);
});
