import { LEGACY_RULE_VALUES_RU } from "../presentation/ru.js";

// Match persisted legacy values exactly; never rewrite character data.
export function isActiveInfusionStatus(status) {
  return status === LEGACY_RULE_VALUES_RU.activeInfusionStatus;
}

export function isLegacyExtraAttackFeature(feature) {
  return feature?.name === LEGACY_RULE_VALUES_RU.extraAttackFeatureName;
}
