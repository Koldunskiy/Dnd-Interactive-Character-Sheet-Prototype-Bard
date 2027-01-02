// Exact persisted input values, not user-interface labels; never rewrite data.
const LEGACY_RULE_VALUES = Object.freeze({
  activeInfusionStatus: "Активна",
  extraAttackFeatureName: "Дополнительная атака",
});

export function isActiveInfusionStatus(status) {
  return status === LEGACY_RULE_VALUES.activeInfusionStatus;
}

export function isLegacyExtraAttackFeature(feature) {
  return feature?.name === LEGACY_RULE_VALUES.extraAttackFeatureName;
}
