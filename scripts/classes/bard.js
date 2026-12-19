export const bardClass = Object.freeze({
  id: "bard",
  spellcasting: "slots",
  hudSlotUnit: "кр.",
  resources(_character, derived) {
    const bardic = derived?.bardicInspiration;
    if (!bardic) return [];
    return [{
      id: "bardicInspiration",
      label: "Бардское вдохновение",
      hudLabel: "Вдохновение барда",
      eyebrow: "Класс",
      kind: "pips",
      current: bardic.current,
      max: bardic.max,
      subtitle: bardic.dice ?? "",
      refresh: bardic.refresh,
      showInMelee: true,
      pipAction: "bardic-set-current",
      showInHud: true,
      raw: bardic,
    }];
  },
});
