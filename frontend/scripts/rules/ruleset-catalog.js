export const BARD_RULESET_ID = "bard-2014-swords";
export const ARTIFICER_RULESET_ID = "artificer-armorer-2014";
export const ALTERNATE_MONK_RULESET_ID =
  "laserllama-alternate-monk-open-hand-snapshot-2026-10-29";
export const GENERIC_RULESET_ID = "generic-2014";

export const RULESET_IDS = Object.freeze([
  BARD_RULESET_ID,
  ARTIFICER_RULESET_ID,
  ALTERNATE_MONK_RULESET_ID,
  GENERIC_RULESET_ID,
]);

export function isKnownRulesetId(id) {
  return typeof id === "string" && RULESET_IDS.includes(id);
}
