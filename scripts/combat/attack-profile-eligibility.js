export function isAttackProfileEligible(sequenceKind, profileId, profiles, state = null) {
  if (!profiles || !Object.hasOwn(profiles, profileId)) return false;
  if (sequenceKind === "returned-projectile") {
    const continuation = state?.monk?.techniqueRuntime?.deflectContinuation;
    return profileId === "returnedProjectile" &&
      continuation?.kind === "missile-return" &&
      continuation.consumed !== true &&
      typeof continuation.id === "string";
  }
  if (profileId === "returnedProjectile") return false;
  if (["flurry", "bonus-unarmed", "reaction-unarmed"].includes(sequenceKind)) {
    return profileId === "unarmed";
  }
  return sequenceKind === "attack-action";
}

export function getEligibleAttackProfiles(sequenceKind, profiles, state = null) {
  return Object.entries(profiles ?? {})
    .filter(([id]) => isAttackProfileEligible(sequenceKind, id, profiles, state));
}

export function resolveAttackProfileId(sequenceKind, profiles, requestedId = null, state = null) {
  const eligible = getEligibleAttackProfiles(sequenceKind, profiles, state).map(([id]) => id);
  if (requestedId && eligible.includes(requestedId)) return requestedId;
  if (eligible.includes("unarmed")) return "unarmed";
  return eligible[0] ?? requestedId ?? "unarmed";
}
