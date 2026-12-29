const ARTIFICER_RESOURCE_META = Object.freeze([
  { id: "flashOfGenius", label: "Вспышка гениальности", showInHud: true },
  { id: "defensiveField", label: "Защитное поле", showInHud: true },
  { id: "spellStoringItem", label: "Хранилище заклинаний", showInHud: false },
]);

export const artificerClass = Object.freeze({
  id: "artificer",
  spellcasting: "slots",
  hudSlotUnit: "круг",
  sheetHudAlways: true,
  resources(character) {
    const stored = character?.combat?.artificerResources ?? {};
    return ARTIFICER_RESOURCE_META.map((meta) => {
      const entry = stored[meta.id] ?? {};
      const max = Math.max(0, Number(entry.max ?? 0));
      const current = Math.min(Math.max(0, Number(entry.current ?? 0)), max);
      return {
        id: meta.id,
        label: meta.label,
        hudLabel: meta.label,
        eyebrow: "Класс",
        kind: "counter",
        current,
        max,
        subtitle: "",
        refresh: entry.refresh ?? "Долгий отдых",
        showInMelee: true,
        showInHud: meta.showInHud,
        control: { resourceAttribute: "data-artificer-resource", deltaAttribute: "data-artificer-delta" },
      };
    });
  },
});
