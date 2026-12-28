import { MONK_TECHNIQUES } from "../../data/monk-techniques.js";
import { getEffectiveSelectedTechniqueIds } from "../selectors/techniques.js";

export function isPracticedStrikeEligible(technique, attack) {
  return technique?.eligibleStrike === true &&
    technique.id !== "ll-monk:crushing-strike" &&
    attack?.profileId === "unarmed";
}

export function strikeChoices(state, attack = null) {
  const effective = getEffectiveSelectedTechniqueIds(state);
  if (attack?.profileId === "returnedProjectile") return [];
  return MONK_TECHNIQUES.filter((entry) => entry.eligibleStrike && effective.has(entry.id) &&
    ["ll-monk:empowered-strike", "ll-monk:stunning-strike",
      "ll-monk:crippling-strike", "ll-monk:slowing-strike",
      "ll-monk:crushing-strike"].includes(entry.id) &&
    (!attack || entry.unarmedOnly !== true || attack.profileId === "unarmed"));
}

export function techniqueUnavailableReason(state, sequence, attack, technique, paymentMode = "ki") {
  const runtime = state.monk?.techniqueRuntime ?? {};
  if (paymentMode === "ki" && sequence?.parentFeature === "deflect-counter") {
    return "Контратака после отражения не предлагает техники за ци.";
  }
  if (technique.limit === "once-per-turn" && runtime[technique.id]?.usedThisTurn) {
    return "Уже применена в этом ходу.";
  }
  if (technique.limit === "once-per-short-or-long-rest" &&
      runtime[technique.id]?.usedUntilRest) return "Уже применена после отдыха.";
  if (paymentMode !== "practiced" &&
      Number(state.combat?.ki?.current) < Number(technique.payment.match(/\d+/)?.[0] ?? 0)) {
    return "Недостаточно ци.";
  }
  if (paymentMode === "practiced" &&
      (technique.eligibleStrike !== true || technique.id === "ll-monk:crushing-strike")) {
    return "Эта техника не подходит для отработанного применения.";
  }
  if (paymentMode === "practiced" && !isPracticedStrikeEligible(technique, attack)) {
    return "Отработанное применение доступно только после безоружного попадания.";
  }
  if (paymentMode === "practiced" &&
      (["reaction-unarmed", "returned-projectile"].includes(sequence.kind) ||
       state.battleConsole?.current && state.battleConsole.current.phase !== "own-turn")) {
    return "Отработанное применение доступно только в свой ход.";
  }
  if (technique.unarmedOnly && attack.profileId !== "unarmed") {
    return "Требуется безоружное попадание.";
  }
  if (attack.profileId !== "unarmed" &&
      !(attack.profileSnapshot?.attackKind === "weapon" &&
        attack.profileSnapshot?.melee === true &&
        attack.profileSnapshot?.martialArtsEligible === true)) {
    return "Требуется попадание безоружной атакой или подходящим оружием ближнего боя для Боевых искусств.";
  }
  if (paymentMode === "practiced") {
    if (Number(state.combat?.practiced?.current) < 1) return "Нет применений отработанного удара.";
    if (runtime.practicedUsedThisTurn) return "Отработанный удар уже использован в этом ходу.";
  }
  return "";
}

export function hasUsableStrike(state, sequence, attack) {
  return strikeChoices(state, attack).some((technique) =>
    ["ki", "practiced"].some((mode) =>
      techniqueUnavailableReason(state, sequence, attack, technique, mode) === ""));
}
