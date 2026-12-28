import test from "node:test";
import assert from "node:assert/strict";

import { character as aurelia } from "../../data/character.js";
import { sara } from "../../data/sara.js";
import { edvin } from "../../data/edvin.js";
import {
  ABILITY_ORDER,
  abilityCost,
  getPointBuyBudget,
  getPointBuySummary,
} from "../../scripts/rules/point-buy.js";

test("ability cost follows the standard table and extends linearly above 15", () => {
  const expected = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9, 16: 10, 18: 12, 20: 14 };
  for (const [score, cost] of Object.entries(expected)) {
    assert.equal(abilityCost(Number(score)), cost, score);
  }
  assert.equal(abilityCost(7), 0);
  assert.equal(abilityCost(1), 0);
  assert.equal(abilityCost("x"), 0);
  assert.equal(abilityCost(undefined), 0);
});

test("budget is 27 plus 2 per milestone level up to the current level", () => {
  assert.equal(getPointBuyBudget(1), 27);
  assert.equal(getPointBuyBudget(3), 27);
  assert.equal(getPointBuyBudget(4), 29);
  assert.equal(getPointBuyBudget(12), 33);
  assert.equal(getPointBuyBudget(13), 33);
  assert.equal(getPointBuyBudget(19), 37);
  assert.equal(getPointBuyBudget(20), 37);
  assert.equal(getPointBuyBudget("x"), 27);
});

test("summary for the real heroes", () => {
  assert.deepEqual(getPointBuySummary(edvin.abilities, edvin.profile.level),
    { spent: 33, budget: 33, remaining: 0, over: false });
  assert.deepEqual(getPointBuySummary(sara.abilities, sara.profile.level),
    { spent: 37, budget: 33, remaining: -4, over: true });
  const bard = getPointBuySummary(aurelia.abilities, aurelia.profile.level);
  assert.equal(bard.budget, 33);
  assert.equal(bard.remaining, bard.budget - bard.spent);
  assert.equal(ABILITY_ORDER.length, 6);
});
