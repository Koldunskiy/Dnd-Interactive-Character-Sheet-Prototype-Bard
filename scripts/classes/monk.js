export const monkClass = Object.freeze({
  id: "monk",
  spellcasting: "none",
  attacksPerAction(character) {
    const level = Math.max(1, Number(character?.profile?.level ?? 1));
    return level >= 5 ? 2 : 1;
  },
  resources(_character, derived) {
    const entries = [
      { id: "ki", label: "Ци", value: derived?.ki },
      { id: "practiced", label: "Отработанные удары", value: derived?.practiced },
    ];
    return entries
      .filter((entry) => entry.value)
      .map((entry) => ({
        id: entry.id,
        label: entry.label,
        hudLabel: entry.label,
        eyebrow: "Класс",
        kind: "counter",
        current: Number(entry.value.current ?? 0),
        max: Number(entry.value.maximum ?? entry.value.max ?? 0),
        subtitle: "",
        refresh: "",
        showInMelee: false,
        showInHud: false,
      }));
  },
  clampState(nextState, derived) {
    nextState.combat.hp.current = Math.min(
      Math.max(0, Number(nextState.combat.hp.current)),
      derived.maxHitPoints,
    );
    nextState.combat.ki.current = Math.min(
      Math.max(0, Number(nextState.combat.ki.current)),
      derived.monk.kiMaximum,
    );
    nextState.combat.practiced.current = Math.min(
      Math.max(0, Number(nextState.combat.practiced.current)),
      derived.monk.practicedMaximum,
    );
  },
});
