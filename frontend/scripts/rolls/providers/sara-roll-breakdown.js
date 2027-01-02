import { ABILITY_KEYS, SKILL_ID_META } from "../../rules/core.js";
import { ABILITY_LABELS_RU, SKILL_LABELS_RU } from "../../presentation/ru.js";
import { getDerivedStats } from "../../derived-stats.js";
import {
  getEffectiveTechniqueIds,
  isTechniqueEffectivelySelected,
} from "../../selectors/techniques.js";
import { hasCapability } from "../../characters.js";

export function getSaraRollBreakdown(character, kind, id) {
  if (!hasCapability(character?.profile?.id, "battleConsole")) {
    return { ok: false, reason: "Для этого персонажа источник броска ещё не подключён." };
  }
  const derived = getDerivedStats(character);
  if (kind === "ability-check" && ABILITY_KEYS.includes(id)) {
    const base = Number(derived.abilityModifiers?.[id]);
    const check = Number(derived.abilityChecks?.[id]);
    const jackOfAllTrades = derived.hasJackOfAllTrades && Number.isFinite(check) && check !== base
      ? check - base : 0;
    const sources = [{ id: "ability-modifier", label: ABILITY_LABELS_RU[id], value: base }];
    if (jackOfAllTrades) {
      sources.push({ id: "jack-of-all-trades", label: "Мастер на все руки", value: jackOfAllTrades });
    }
    return {
      ok: true,
      ability: id,
      label: `Проверка: ${ABILITY_LABELS_RU[id]}`,
      totalModifier: base + jackOfAllTrades,
      sources,
    };
  }
  if (kind === "ability-check" && SKILL_ID_META[id]) {
    const skill = (character.skills ?? []).find((entry) => entry.id === id) ?? {};
    const ability = id === "persuasion" &&
      isTechniqueEffectivelySelected(character, "ll-monk:mantle-of-courtesy")
      ? "wisdom"
      : SKILL_ID_META[id].ability;
    const abilityModifier = Number(derived.abilityModifiers?.[ability]);
    const total = Number(derived.skills?.[id]);
    const proficiency = total - abilityModifier;
    return {
      ok: true,
      ability,
      skillId: id,
      label: SKILL_LABELS_RU[id],
      totalModifier: total,
      sources: [
        { id: "ability-modifier", label: ABILITY_LABELS_RU[ability], value: abilityModifier },
        ...(proficiency ? [{
          id: "proficiency",
          label: skill.expertise ? "Экспертность" : "Владение",
          value: proficiency,
        }] : []),
      ],
    };
  }
  if (kind === "saving-throw" && ABILITY_KEYS.includes(id)) {
    const modifier = Number(derived.savingThrows?.[id]);
    const base = Number(derived.abilityModifiers?.[id]);
    const proficiency = modifier - base;
    return {
      ok: true,
      ability: id,
      savingThrow: true,
      label: `Спасбросок: ${ABILITY_LABELS_RU[id]}`,
      totalModifier: modifier,
      evasionAvailable: getEffectiveTechniqueIds(character).includes("base:evasion"),
      sources: [
        { id: "ability-modifier", label: ABILITY_LABELS_RU[id], value: base },
        ...(proficiency ? [{
          id: "proficiency",
          label: "Владение спасброском",
          value: proficiency,
        }] : []),
      ],
    };
  }
  return { ok: false, reason: "Выбранный параметр не найден." };
}
