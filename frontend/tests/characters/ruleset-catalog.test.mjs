import test from "node:test";
import assert from "node:assert/strict";

import { character as aurelia } from "../../data/character.js";
import { edvin } from "../../data/edvin.js";
import { sara } from "../../data/sara.js";
import {
  ALTERNATE_MONK_RULESET_ID,
  ARTIFICER_RULESET_ID,
  BARD_RULESET_ID,
  GENERIC_RULESET_ID,
  RULESET_IDS,
  isKnownRulesetId,
} from "../../scripts/rules/ruleset-catalog.js";
import { ALTERNATE_MONK_RULESET_ID as monkFromRules } from "../../scripts/rules/alternate-monk.js";
import { ARTIFICER_RULESET_ID as artificerFromRules } from "../../scripts/rules/artificer.js";
import { CHARACTER_DESCRIPTORS } from "../../scripts/characters.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";

test("catalog ids match the rule modules and the built-in descriptors", () => {
  assert.equal(ALTERNATE_MONK_RULESET_ID, monkFromRules);
  assert.equal(ARTIFICER_RULESET_ID, artificerFromRules);
  assert.equal(BARD_RULESET_ID, "bard-2014-swords");
  assert.equal(GENERIC_RULESET_ID, "generic-2014");
  assert.deepEqual(
    [...RULESET_IDS].sort(),
    [ALTERNATE_MONK_RULESET_ID, ARTIFICER_RULESET_ID, BARD_RULESET_ID, GENERIC_RULESET_ID].sort(),
  );
  for (const descriptor of Object.values(CHARACTER_DESCRIPTORS)) {
    assert.ok(isKnownRulesetId(descriptor.rulesetId), descriptor.id);
  }
});

test("isKnownRulesetId rejects empty, non-string and unknown values", () => {
  for (const value of ["", null, undefined, 7, "future-ruleset"]) {
    assert.equal(isKnownRulesetId(value), false, String(value));
  }
});

test("every catalog ruleset has a deriver", () => {
  const samples = {
    [BARD_RULESET_ID]: aurelia,
    [ARTIFICER_RULESET_ID]: edvin,
    [ALTERNATE_MONK_RULESET_ID]: sara,
    [GENERIC_RULESET_ID]: aurelia,
  };
  for (const id of RULESET_IDS) {
    const clone = structuredClone(samples[id]);
    clone.profile.rulesetId = id;
    assert.doesNotThrow(() => getDerivedStats(clone), id);
  }
});
