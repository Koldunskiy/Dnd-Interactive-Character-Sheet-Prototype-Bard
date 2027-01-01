import test from "node:test";
import assert from "node:assert/strict";

import { character as aurelia } from "../../data/character.js";
import { edvin } from "../../data/edvin.js";
import { sara } from "../../data/sara.js";
import { clampCharacterLevel } from "../../scripts/rules/core.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";

const LEVEL_CASES = [
  [3.5, 3],
  [3.99, 3],
  [0, 1],
  [-1, 1],
  [25, 20],
  [20.9, 20],
  ["abc", 1],
  [null, 1],
  [undefined, 1],
  ["7", 7],
  [Number.NaN, 1],
  [Number.POSITIVE_INFINITY, 20],
  [Number.NEGATIVE_INFINITY, 1],
];

function proficiencyFor(level) {
  return 2 + Math.floor((level - 1) / 4);
}

function findNaN(value, path, seen = new WeakSet()) {
  if (typeof value === "number") return Number.isNaN(value) ? [path] : [];
  if (value === null || typeof value !== "object" || seen.has(value)) return [];
  seen.add(value);
  return Object.entries(value).flatMap(([key, child]) => findNaN(child, `${path}.${key}`, seen));
}

function withLevel(source, level) {
  const clone = structuredClone(source);
  clone.profile.level = level;
  return clone;
}

test("clampCharacterLevel returns an integer from 1 to 20 for any input", () => {
  for (const [input, expected] of LEVEL_CASES) {
    assert.equal(clampCharacterLevel(input), expected, `input: ${String(input)}`);
  }
});

for (const [input, expected] of LEVEL_CASES) {
  test(`Bard derived values stay finite for level ${String(input)}`, () => {
    const character = withLevel(aurelia, input);
    delete character.combat.hp.max;
    delete character.combat.hp.maxOverride;

    const derived = getDerivedStats(character);

    assert.equal(derived.level, expected);
    assert.equal(derived.proficiencyBonus, proficiencyFor(expected));
    assert.ok(Number.isFinite(derived.maxHitPoints), "maxHitPoints is finite");
    assert.deepEqual(findNaN(derived, "derived"), []);
  });
}

for (const [name, source] of [["Artificer", edvin], ["Monk", sara]]) {
  for (const [input, expected] of [["abc", 1], [3.5, 3]]) {
    test(`${name} derived level is normalized for ${String(input)}`, () => {
      const derived = getDerivedStats(withLevel(source, input));

      assert.equal(derived.level, expected);
      assert.ok(Number.isFinite(derived.proficiencyBonus), "proficiencyBonus is finite");
    });
  }
}
