import { isPracticedStrikeEligible } from "./strike-choices.js";

export function getDefaultStrikePaymentMode({ state, sequence, attack, technique }) {
  if (!isPracticedStrikeEligible(technique, attack)) return "ki";
  if (["reaction-unarmed", "returned-projectile"].includes(sequence?.kind)) return "ki";
  const battle = state?.battleConsole?.current;
  if (!battle || battle.phase !== "own-turn") return "ki";
  if (!(Number(state?.combat?.practiced?.current) >= 1)) return "ki";
  if (state?.monk?.techniqueRuntime?.practicedUsedThisTurn === true) return "ki";
  return "practiced";
}

export function resolveStrikePaymentMode({
  manualPaymentMode,
  paymentModeExplicit = false,
  state,
  sequence,
  attack,
  technique,
}) {
  if (paymentModeExplicit && ["ki", "practiced"].includes(manualPaymentMode)) {
    return manualPaymentMode;
  }
  return getDefaultStrikePaymentMode({ state, sequence, attack, technique });
}
