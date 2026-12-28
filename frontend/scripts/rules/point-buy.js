export const ABILITY_ORDER = [
  "strength",
  "dexterity",
  "constitution",
  "intelligence",
  "wisdom",
  "charisma",
];

export const POINT_BUY_START = 27;
export const POINT_BUY_MILESTONE_LEVELS = [4, 8, 12, 16, 19];

const BASE_COSTS = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };

export function abilityCost(score) {
  const value = Math.trunc(Number(score));
  if (!Number.isFinite(value) || value <= 8) return 0;
  if (value >= 15) return 9 + (value - 15);
  return BASE_COSTS[value];
}

export function getPointBuyBudget(level) {
  const current = Number(level);
  const safeLevel = Number.isFinite(current) ? current : 1;
  return POINT_BUY_START +
    2 * POINT_BUY_MILESTONE_LEVELS.filter((milestone) => milestone <= safeLevel).length;
}

export function getPointBuySummary(abilities, level) {
  const spent = ABILITY_ORDER.reduce((sum, id) => sum + abilityCost(abilities?.[id]), 0);
  const budget = getPointBuyBudget(level);
  return { spent, budget, remaining: budget - spent, over: spent > budget };
}
