import test from "node:test";
import assert from "node:assert/strict";

import { character as aurelia } from "../../data/character.js";
import { edvin } from "../../data/edvin.js";
import { sara } from "../../data/sara.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";

function withRuleset(source, rulesetId, patch = {}) {
  const clone = structuredClone(source);
  clone.profile.rulesetId = rulesetId;
  Object.assign(clone.profile, patch);
  return clone;
}

test("an unknown non-empty ruleset fails loudly instead of using Bard numbers", () => {
  for (const source of [aurelia, edvin, sara]) {
    assert.throws(
      () => getDerivedStats(withRuleset(source, "future-ruleset")),
      /Unknown ruleset: future-ruleset\./,
    );
  }
});

test("a missing ruleset keeps the legacy Bard calculation", () => {
  const legacy = structuredClone(aurelia);
  delete legacy.profile.rulesetId;
  const derived = getDerivedStats(legacy);
  assert.equal(derived.level, 12);
  assert.ok(derived.bardicInspiration);
  const empty = getDerivedStats(withRuleset(aurelia, ""));
  assert.equal(empty.level, 12);
});

test("generic-2014 shares core numbers with the base calculation and has no Bard parts", () => {
  const asBard = getDerivedStats(withRuleset(aurelia, "bard-2014-swords"));
  const generic = getDerivedStats(withRuleset(aurelia, "generic-2014", { className: "Воин" }));
  for (const key of [
    "level", "proficiencyBonus", "armorClass", "maxHitPoints", "initiative",
    "passivePerception", "abilityModifiers", "savingThrows", "skills",
  ]) {
    assert.deepEqual(generic[key], asBard[key], key);
  }
  assert.equal(generic.bardicInspiration, null);
  assert.deepEqual(generic.spellSlots, []);
  assert.deepEqual(generic.bardProgression.slots, {});
  assert.equal(generic.cantripsKnown, 0);
  assert.equal(generic.spellsKnown, 0);
});

test("generic-2014 ignores the Bard class name when building spell data", () => {
  const generic = getDerivedStats(withRuleset(aurelia, "generic-2014"));
  assert.deepEqual(generic.spellSlots, []);
  assert.equal(generic.bardicInspiration, null);
});
