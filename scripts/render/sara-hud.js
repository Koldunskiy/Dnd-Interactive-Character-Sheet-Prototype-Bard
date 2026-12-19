import { getDerivedStats } from "../derived-stats.js";
import { getActionBudget } from "../battle/model.js";
import { escapeHtml } from "./shared/spell-card.js";
import { icon } from "./icons.js";
import { concentrationLabelRu } from "../presentation/ru.js";
import { getClassModule, hasCapability } from "../characters.js";
import { isSaraUxV12 } from "./shared/sara-ux-flag.js";
import { getClassDefinition, getClassResources } from "../classes/registry.js";

export function getSaraHudModel(state, derived = getDerivedStats(state)) {
  return getSheetHudModel(state, derived);
}

export function getSheetHudModel(state, derived = getDerivedStats(state)) {
  const classModule = getClassModule(state?.profile?.id);
  const budget = getActionBudget(state);
  const effects = Array.isArray(state?.ui?.activeEffects)
    ? state.ui.activeEffects.filter((effect) =>
      effect && typeof effect === "object" && typeof effect.name === "string" &&
      effect.name.trim())
    : [];
  const shared = {
    profileId: state?.profile?.id ?? null,
    hp: derived.currentHitPoints,
    maxHp: derived.maxHitPoints,
    tempHp: derived.tempHitPoints,
    armorClass: derived.armorClass,
    spellSlots: Array.isArray(derived.spellSlots) ? derived.spellSlots.map((slot) => ({
      level: slot.level,
      max: slot.max,
      used: slot.used,
      available: slot.available,
    })) : [],
    actionAvailable: budget.actionAvailable,
    bonusActionAvailable: budget.bonusActionAvailable,
    reactionAvailable: budget.reactionAvailable,
    battlePhase: state?.battleConsole?.current?.phase ?? null,
    speed: derived.monk?.speedFeet ?? state?.profile?.speedFeet ?? null,
    resources: getClassResources(classModule, state, derived).filter((resource) => resource.showInHud),
    slotUnit: getClassDefinition(classModule)?.hudSlotUnit ?? "кр.",
    concentration: concentrationLabelRu(state?.combat?.concentration),
    initiative: (() => {
      const battle = state?.battleConsole?.current;
      const initiative = battle?.initiative;
      if (!battle?.id || !["waiting", "own-turn", "paused"].includes(battle.phase) ||
          !initiative || !Number.isSafeInteger(initiative.total) ||
          !Number.isSafeInteger(initiative.rawD20)) return null;
      return {
        total: initiative.total,
        rawD20: initiative.rawD20,
        modifierSources: Array.isArray(initiative.sources) ? initiative.sources : [],
      };
    })(),
    effects: effects.map(({ name, source, duration, notes }) => ({
      name, source, duration, notes,
    })),
  };
  if (classModule === "monk") {
    return {
      ...shared,
      ki: derived.ki,
      practiced: derived.practiced,
      speed: derived.monk?.speedFeet,
      bardicInspiration: derived.bardicInspiration ?? null,
    };
  }
  if (classModule === "artificer") {
    return {
      ...shared,
      artificerResources: state?.combat?.artificerResources ?? {},
    };
  }
  return {
    ...shared,
    bardicInspiration: derived.bardicInspiration ?? null,
  };
}

export function renderSaraEndBattleButton(state, owner) {
  const battle = state?.battleConsole?.current;
  if (!hasCapability(state?.profile?.id, "battleConsole") || !battle?.id ||
      !["waiting", "own-turn", "paused"].includes(battle.phase) ||
      typeof owner?.characterId !== "string" ||
      !Number.isInteger(owner.sessionGeneration)) return "";
  return `<button type="button" class="endb" data-sara-end-battle data-workspace-action="end-battle" data-battle-id="${escapeHtml(battle.id)}"
    data-battle-owner="${escapeHtml(JSON.stringify([owner.characterId, owner.sessionGeneration]))}">Завершить бой</button>`;
}

export function renderSaraQuickActions({ hp, workspaceOpen = false } = {}) {
  const disabled = workspaceOpen ? ' disabled title="Сначала закройте открытую панель"' : "";
  return `<div class="sara-quick-actions" role="group" aria-label="Быстрые действия с ХП">
    <button type="button" class="qbtn dmg sara-quick-actions__damage" data-battle-incoming-direct aria-label="Получить урон"${disabled}>${icon("minus")}<span aria-hidden="true">Урон</span></button>
    <button type="button" class="qbtn heal${hp === 0 ? " gold" : ""} sara-quick-actions__heal" data-battle-command-open="external-healing" aria-label="Получить лечение"${disabled}>${icon("plus")}<span aria-hidden="true">Лечение</span></button>
  </div>`;
}

export function renderSaraHud(model, {
  compact = false,
  presentation = "scene",
  section = "all",
  hideReaction = false,
  showZeroHpBanner = false,
  quickActionsMarkup = "",
} = {}) {
  if (model.profileId && !hasCapability(model.profileId, "battleConsole")) {
    if (isSaraUxV12() || getClassDefinition(getClassModule(model.profileId))?.sheetHudAlways === true) {
      const slotText = (model.spellSlots ?? [])
        .map((slot) => `${slot.level} ${model.slotUnit ?? "кр."}: ${slot.available} / ${slot.max}`)
        .join(" · ");
      const resourceMarkup = (model.resources ?? []).map((resource) =>
        `<div><span>${escapeHtml(resource.hudLabel ?? resource.label)}</span><strong>${escapeHtml(resource.current ?? "—")} / ${escapeHtml(resource.max ?? "—")}</strong></div>`).join("\n        ");
      return `<section class="battle-hud battle-hud--sheet" aria-label="Ресурсы листа">
        <div><span>ХП</span><strong>${escapeHtml(model.hp)} / ${escapeHtml(model.maxHp)}</strong></div>
        <div><span>Ячейки заклинаний</span><strong>${slotText || "—"}</strong></div>
        ${resourceMarkup}
      </section>`;
    }
    return `<section class="battle-hud battle-hud--legacy" aria-label="Показатели боя">
      <div><span>ХП</span><strong>${escapeHtml(model.hp)}</strong></div>
      <div><span>Ци</span><strong>${escapeHtml(model.ki?.current ?? "—")} / ${escapeHtml(model.ki?.maximum ?? "—")}</strong></div>
    </section>`;
  }
  const layout = ["scene", "header", "task"].includes(presentation) ? presentation : "scene";
  const format = (value) => escapeHtml(value ?? "—");
  const resource = (label, current, maximum, kind, extra = {}) => {
    const valid = typeof current === "number" && Number.isFinite(current) && current >= 0 &&
      typeof maximum === "number" && Number.isFinite(maximum) && maximum > 0;
    const currentText = typeof current === "number" && Number.isFinite(current)
      ? format(current) : "—";
    const maximumText = typeof maximum === "number" && Number.isFinite(maximum)
      ? format(maximum) : "—";
    const valueText = `${currentText} / ${maximumText}`;
    const percent = valid ? (current >= maximum ? 100 : current / maximum * 100) : 0;
    const meterAttributes = valid
      ? `aria-valuemin="0" aria-valuemax="${maximum}" aria-valuenow="${Math.min(current, maximum)}"${current > maximum ? ` aria-valuetext="${escapeHtml(valueText)}"` : ""}`
      : "";
    const temp = kind === "hp" && typeof model.tempHp === "number" &&
      Number.isFinite(model.tempHp) && model.tempHp > 0
      ? `<span class="sara-hud__temp" aria-label="Временные ХП">Временные ХП +${format(model.tempHp)}</span>` : "";
    const segments = kind === "ki" && valid && Number.isSafeInteger(maximum) &&
      maximum <= 40
      ? `<span class="sara-hud__segments" aria-hidden="true" style="--sara-segment-count:${maximum}">${Array.from({ length: maximum }, (_, index) =>
        `<span class="${index < Math.min(current, maximum) ? "is-filled" : ""}"></span>`).join("")}</span>`
      : "";
    const pips = kind === "pips" && Number.isSafeInteger(maximum) && maximum >= 0 && maximum <= 40
      ? `<div class="sara-hud__pips" aria-label="${escapeHtml(label)}: ${format(current)} / ${format(maximum)}">${Array.from({ length: maximum }, (_, index) => {
        const pipIndex = index + 1;
        return `<button type="button" class="sara-hud__pip ${index < current ? "is-filled" : ""}"${extra.pipAction ? ` data-action="${escapeHtml(extra.pipAction)}" data-charge-index="${pipIndex}"` : ""} aria-label="Установить значение ${pipIndex} из ${maximum}" aria-pressed="${index < current ? "true" : "false"}"></button>`;
      }).join("")}</div>`
      : "";
    const control = extra.control && typeof extra.control.resourceAttribute === "string" &&
      typeof extra.control.deltaAttribute === "string"
      ? `<div class="sara-hud__extra-control" role="group" aria-label="${escapeHtml(label)}">
          <button type="button" class="btn btn--utility" ${extra.control.resourceAttribute}="${escapeHtml(extra.resourceId ?? "")}" ${extra.control.deltaAttribute}="-1" aria-label="Уменьшить: ${escapeHtml(label)}">−</button>
          <strong>${valueText}</strong>
          <button type="button" class="btn btn--utility" ${extra.control.resourceAttribute}="${escapeHtml(extra.resourceId ?? "")}" ${extra.control.deltaAttribute}="1" aria-label="Увеличить: ${escapeHtml(label)}">+</button>
        </div>`
      : "";
    return `<article class="sara-hud__resource sara-hud__resource--${kind}">
      <div class="sara-hud__resource-heading">${icon(kind === "hp" ? "heart" : "ki")}<span>${label}</span><strong>${kind === "hp" ? (current === 0 ? "0 ХП" : currentText) : valueText}${temp}</strong></div>
      <div class="sara-hud__track"${valid ? ` role="meter" aria-label="${label}" ${meterAttributes}` : ` aria-label="${label}: нет корректных данных"`} style="--sara-resource-fill:${percent}%">
        <span class="sara-hud__fill"></span>
        ${segments}
        ${pips}
      </div>
      ${valid ? "" : `<span class="sara-hud__invalid">Нет корректных данных</span>`}
      ${kind === "hp" ? quickActionsMarkup : ""}
      ${control}
    </article>`;
  };
  const effects = (model.effects ?? []).map((effect) => `<li>
    <strong>${format(effect.name)}</strong>
    ${[effect.source, effect.duration, effect.notes].filter((value) =>
      typeof value === "string" && value.trim()).map((value) =>
      `<span>${format(value)}</span>`).join("")}
  </li>`).join("");
  const slotTotals = (model.spellSlots ?? []).reduce((totals, slot) => ({
    available: totals.available + (Number.isSafeInteger(slot.available) ? slot.available : 0),
    max: totals.max + (Number.isSafeInteger(slot.max) ? slot.max : 0),
  }), { available: 0, max: 0 });
  const isHeader = layout === "header";
  const includeResources = section !== "status";
  const includeStatus = section !== "resources";
  const battleChips = model.battlePhase === "own-turn"
    ? `<div class="sara-hud__turn-chips" aria-label="Доступные типы действий">
        <span class="chip ${model.actionAvailable ? "is-available" : "is-spent"}">Действие</span>
        <span class="chip ${model.bonusActionAvailable ? "is-available" : "is-spent"}">Бонусное</span>
      </div>` : "";
  const statusMarkup = !includeStatus
    ? ""
    : isHeader
      ? `<div class="sara-hud__secondary">
          ${battleChips}
          ${model.practiced ? `<span>Отработано <strong>${format(model.practiced?.current)}/${format(model.practiced?.maximum)}</strong></span>` : ""}
        </div>`
      : compact
        ? ""
        : `${battleChips}<div class="sara-hud__secondary" aria-label="Показатели боя">
            ${[
              ["КД", model.armorClass, "shield", ""],
              ...(model.practiced ? [["Приёмы", `${format(model.practiced?.current)}/${format(model.practiced?.maximum)}`, "fist", ""]] : []),
              ["Скорость", format(model.speed), "wind", "sara-hud__tile--speed"],
              ...(slotTotals.max > 0 ? [["Ячейки", `${slotTotals.available}/${slotTotals.max}`, "scroll", ""]] : []),
              ["Иниц.", model.initiative ? format(model.initiative.total) : "-", "d20", model.initiative ? "" : "sara-hud__tile--muted"],
              ["Реакция", model.reactionAvailable ? "есть" : "нет", "react", hideReaction || !model.reactionAvailable ? "sara-hud__tile--muted" : ""],
            ].filter(([, , , ,]) => true).filter((tile) => !(tile[0] === "Реакция" && hideReaction)).map(([label, value, iconName, extra]) =>
              `<article class="sara-hud__tile ${extra}" aria-label="${escapeHtml(label)}: ${escapeHtml(value)}${label === "Скорость" && Number.isFinite(model.speed) ? " фт" : ""}">
                ${icon(iconName)}
                <span>${escapeHtml(label)}</span>
                <strong>${escapeHtml(value)}</strong>
              </article>`).join("")}
          </div>
          ${model.concentration ? `<p class="sara-hud__concentration">Концентрация: <strong>${format(model.concentration)}</strong></p>` : ""}
          ${!isHeader && effects ? `<details class="sara-hud__effects"><summary>Эффекты · ${model.effects.length}</summary><ul>${effects}</ul></details>` : ""}`;
  return `<section class="sara-hud sara-hud--${layout}${compact ? " sara-hud--compact" : ""}" aria-label="Показатели Сары">
    ${includeResources && showZeroHpBanner && model.hp === 0 ? `<p class="sara-hud__zero" role="status">0 ХП: Сара без сознания. Лечение возвращает сознание.</p>` : ""}
    ${includeResources ? `<div class="sara-hud__primary">${resource("ХП", model.hp, model.maxHp, "hp")}
      ${model.ki ? resource("Ци", model.ki?.current, model.ki?.maximum, "ki") : ""}
      ${(model.resources ?? []).map((item) => resource(
        item.hudLabel ?? item.label,
        item.current,
        item.max,
        item.kind === "pips" ? "pips" : "counter",
        item.kind === "pips"
          ? { pipAction: item.pipAction }
          : { control: item.control, resourceId: item.id },
      ).replace('sara-hud__resource--counter', 'sara-hud__resource--counter')).join("")}</div>` : ""}
    ${statusMarkup}
  </section>`;
}

export function updateSaraHudRegion(region, model, {
  compact = false,
  presentation = "scene",
  section = "all",
  ...hudOptions
} = {}) {
  if (!region) return;
  const markup = renderSaraHud(model, { compact, presentation, section, ...hudOptions });
  if (region.innerHTML === markup) return;
  const previousKey = region.dataset?.saraHudValueKey ?? "";
  const nextKey = JSON.stringify([
    model?.hp,
    model?.maxHp,
    model?.tempHp,
    model?.ki?.current,
    model?.ki?.maximum,
  ]);
  const openDetails = [...region.querySelectorAll("details")].map((details) => details.open);
  region.innerHTML = markup;
  [...region.querySelectorAll("details")].forEach((details, index) => {
    if (openDetails[index] !== undefined) details.open = openDetails[index];
  });
  if (region.dataset) region.dataset.saraHudValueKey = nextKey;
  if (previousKey && previousKey !== nextKey) {
    region.classList?.remove("sx-flash");
    void region.offsetWidth;
    region.classList?.add("sx-flash");
  }
}
