import {
  MONK_TECHNIQUES,
  MONK_TECHNIQUE_BY_ID,
  WARRIOR_ADEPT_STYLES,
  CLERIC_CANTRIPS,
  MONK_RULESET_PROVENANCE
} from "../../data/monk-techniques.js";
import { getTechniqueAvailability } from "../selectors/techniques.js";
import { applyTechniqueDraft, createTechniqueDraft, validateTechniqueDraft } from "../technique-editor.js";
import { askConfirmation } from "../ui/confirm-sheet.js";
import {
  getSessionContext,
  getState,
  updateSessionState
} from "../state.js";
import {
  completeAwakenThirdEyeMeditation,
  endAwakenThirdEye
} from "../actions/monk.js";
import { getDerivedStats } from "../derived-stats.js";
import {
  activationLabel,
  fightingStylePresentation,
  featureTitle,
  paymentLabel,
  getTechniqueTargetSave,
  sourceLabel,
  subchoiceLabel,
  techniqueTitle,
  spellTitle
} from "../presentation/ru.js";
import { isTechniqueEffectivelySelected } from "../selectors/techniques.js";
import { eligibleEntitlement } from "../functional-mutations.js";
import { setPanelMarkup } from "./sara-dom.js";
import { openSaraTechniqueApplication } from "../workspace/controller.js";

const pendingDrafts = new Map();
const techniqueViews = new Map();
const BATTLE_WORKSPACE_TECHNIQUES = new Set([
  "ll-monk:step-of-the-wind",
  "ll-monk:patient-defense",
  "ll-monk:mystic-regeneration",
  "ll-monk:deflect-strike",
  "ll-monk:deflect-missile",
]);

const TARGET_SAVE_LABELS = {
  constitution: "Телосложение",
  dexterity: "Ловкость",
  wisdom: "Мудрость",
  strength: "Сила",
  charisma: "Харизма",
  intelligence: "Интеллект",
};
const TARGET_SAVE_ORDER = ["constitution", "wisdom", "strength", "dexterity", "charisma", "intelligence"];
const MINE_GROUPS = [
  { id: "hit", label: "После попадания", activations: ["hit"] },
  { id: "reaction", label: "Реакции", activations: ["reaction"] },
  { id: "bonus", label: "Бонусное действие", activations: ["bonus-action"] },
  { id: "action", label: "Действие", activations: ["action"] },
  { id: "other", label: "Броски и пассивные", activations: ["passive", "after-roll", "on-miss", "replace-attack"] },
];
const LEVEL_UP_EXTRA_REPLACEMENTS = 1;

export function groupMineTechniques(entries, selectedIdSet) {
  const buckets = new Map(MINE_GROUPS.map((group) => [group.id, []]));
  for (const entry of entries) {
    if (!selectedIdSet.has(entry.id)) continue;
    const group = MINE_GROUPS.find((candidate) => candidate.activations.includes(entry.activation));
    buckets.get(group ? group.id : "other").push(entry);
  }
  return MINE_GROUPS.map((group) => ({
    id: group.id,
    label: group.label,
    entries: buckets.get(group.id),
  })).filter((group) => group.entries.length > 0);
}

export function firstSentence(text, limit = 110) {
  const source = String(text ?? "").replace(/\s+/g, " ").trim();
  const match = source.match(/^.*?[.!?](?=\s|$)/);
  const sentence = (match ? match[0] : source).trim();
  return sentence.length > limit ? `${sentence.slice(0, limit - 1).trimEnd()}…` : sentence;
}

export function toggleDraftTechniqueIds(ids, techniqueId, desired) {
  const list = Array.isArray(ids) ? ids : [];
  if (desired === "select") {
    return list.includes(techniqueId) ? [...list] : [...list, techniqueId];
  }
  return list.filter((id) => id !== techniqueId);
}

export function applyDraftToggle(pending, techniqueId, desired, revision) {
  if (!pending || pending.baseRevision !== revision) return false;
  pending.draft.ordinaryTechniqueIds = toggleDraftTechniqueIds(
    pending.draft.ordinaryTechniqueIds,
    techniqueId,
    desired
  );
  return true;
}

export function matchesTechniqueFilters(card, view) {
  const query = String(view.searchQuery ?? "").trim().toLocaleLowerCase("ru");
  const level = Number(card.level ?? 0);
  const matchesQuery = !query || String(card.text ?? "").toLocaleLowerCase("ru").includes(query);
  const matchesSource = view.source === "all" || card.source === view.source;
  const matchesType = view.type === "all" || card.type === view.type;
  const matchesSelection = (view.mode !== "mine" && view.filter !== "selected") || card.selected === "true";
  const matchesAvailability = view.filter !== "available" ||
    (card.available === "true" && card.selected !== "true");
  const matchesLevel = view.levelFilter === "all" ||
    (view.levelFilter === "le13" ? level <= 13 : level >= 18);
  const matchesTargetSave = view.mode !== "mine" ||
    view.targetSave === "all" || card.targetSave === view.targetSave;
  return matchesQuery && matchesSource && matchesType && matchesSelection &&
    matchesAvailability && matchesLevel && matchesTargetSave;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#039;");
}

function getSessionKey(context) {
  return `${context.characterId}:${context.sessionGeneration}`;
}

function getTechniqueView(character, key) {
  if (!techniqueViews.has(key)) {
    techniqueViews.set(key, {
      searchQuery: character.ui?.techniques?.searchQuery ?? "",
      source: character.ui?.techniques?.source ?? "all",
      type: character.ui?.techniques?.type ?? "all",
      filter: character.ui?.techniques?.filter ?? "all",
      entitlementEventId: character.ui?.techniques?.entitlementEventId ?? "",
      mode: "mine",
      levelFilter: "all",
      targetSave: "all",
      expandedIds: new Set()
    });
  }
  return techniqueViews.get(key);
}

function filterTechniqueCards(panel, view) {
  let visibleCount = 0;
  panel.querySelectorAll("[data-technique-card]").forEach((card) => {
    const visible = matchesTechniqueFilters({
      text: card.textContent,
      source: card.dataset.source,
      type: card.dataset.type,
      selected: card.dataset.selected,
      available: card.dataset.available,
      level: card.dataset.level,
      targetSave: card.dataset.targetSave,
    }, view);
    card.hidden = !visible;
    if (visible) visibleCount += 1;
  });
  panel.querySelectorAll("[data-technique-group]").forEach((group) => {
    group.hidden = ![...group.querySelectorAll("[data-technique-card]")]
      .some((card) => !card.hidden);
  });
  const empty = panel.querySelector("[data-technique-empty]");
  if (empty) empty.hidden = visibleCount > 0;
}

function selectedIds(character) {
  return new Set([
    ...(character.monk?.ordinaryTechniqueIds ?? []),
    ...Object.values(character.monk?.signatureTechniqueSlots ?? {})
  ]);
}

function techniqueParts(entry, character, draft, derived) {
  const availability = getTechniqueAvailability(character, entry);
  const isSelected = selectedIds(character).has(entry.id);
  const isEffective = isTechniqueEffectivelySelected(character, entry.id);
  const ordinaryChecked = draft?.ordinaryTechniqueIds.includes(entry.id) ?? isSelected;
  const disabled = !availability.available && !isSelected;
  const targetSaveId = getTechniqueTargetSave(entry.id);
  const saveChip = targetSaveId
    ? `<span class="technique-card__badge technique-card__badge--save">Спасбросок цели: ${TARGET_SAVE_LABELS[targetSaveId]} · СЛ ${derived.monk.techniqueSaveDc}</span>`
    : "";
  const editControl = draft
    ? `<button type="button" class="${ordinaryChecked ? "danger" : "gold"}" data-technique-draft="${escapeHtml(entry.id)}" data-desired="${ordinaryChecked ? "remove" : "select"}" aria-pressed="${ordinaryChecked ? "true" : "false"}" ${disabled ? "disabled" : ""}>${ordinaryChecked ? "Убрать из набора" : "Выбрать"}</button>`
    : `<span class="technique-card__status">${isSelected ? isEffective ? "Выбрана · действует" : `Сохранена, но недоступна: ${escapeHtml(availability.reason ?? "проверьте требования")}` : availability.available ? "Доступна" : escapeHtml(availability.reason)}</span>`;
  const isStrikeFollowUp = Boolean(entry.eligibleStrike);
  const isRollAmendment = ["ll-monk:mantle-of-courtesy", "ll-monk:indomitable-spirit"].includes(entry.id);
  const isUnroutedRollContinuation = entry.activation === "on-miss" && entry.id === "ll-monk:seeking-strike";
  const useControl = !isStrikeFollowUp && !BATTLE_WORKSPACE_TECHNIQUES.has(entry.id) &&
    !isRollAmendment && !isUnroutedRollContinuation && isEffective && availability.available &&
    (entry.category !== "passive" || entry.id === "ll-monk:heavenly-step") && !draft
    ? `<button type="button" class="primary" data-technique-use="${escapeHtml(entry.id)}"
        data-workspace-invoker="technique-use:${escapeHtml(entry.id)}">Применить</button>`
    : "";
  const battleHint = entry.activation === "reaction" ? "В бою: в разделе «По мне атакуют»"
    : entry.activation === "bonus-action" ? "В бою: в разделе «Бонусное действие»"
      : "В бою: в разделе «Другое действие»";
  const workspaceHint = isStrikeFollowUp
    ? `<p class="technique-card__status">В бою: после попадания, на панели удара</p>`
    : isRollAmendment
      ? `<p class="technique-card__status">Доступна только как продолжение подходящего физического броска.</p>`
    : isUnroutedRollContinuation
      ? `<p class="technique-card__status">Требует записи подходящего промаха; отдельный запуск недоступен, так как продолжение промаха не подключено.</p>`
    : BATTLE_WORKSPACE_TECHNIQUES.has(entry.id)
      ? `<p class="technique-card__status">${battleHint}</p>` : "";
  const newChip = entry.minimumMonkLevel === 13 && Number(character.profile?.level) === 13
    ? `<span class="technique-card__badge technique-card__badge--new">новая · 13 ур.</span>` : "";
  return { availability, isSelected, isEffective, editControl, useControl, workspaceHint, saveChip, newChip };
}

function renderTechniqueCard(entry, character, draft, derived) {
  const parts = techniqueParts(entry, character, draft, derived);
  const targetSaveId = getTechniqueTargetSave(entry.id);
  const source = sourceLabel(entry.sourceId);
  const iconPath = entry.category === "passive"
    ? '<path d="M12 3 14.5 9.5 21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3Z"/>'
    : entry.category === "choice"
      ? '<circle cx="12" cy="12" r="8"/><path d="M12 8v8M8 12h8"/>'
      : '<path d="M12 3 14 9l6 3-6 3-2 6-2-6-6-3 6-3 2-6Z"/>';
  return `
    <article class="technique-card ${parts.isSelected ? "technique-card--selected" : ""}${parts.isSelected ? " tcard mine" : ""}"
      data-technique-card data-available="${parts.availability.available}" data-effective="${parts.isEffective}"
      data-source="${entry.sourceId === "laserllama-core" ? "core" : "expanded"}"
      data-target-save="${targetSaveId ?? "none"}" data-level="${entry.minimumMonkLevel}"
      data-type="${escapeHtml(entry.category)}" data-selected="${parts.isSelected}">
      <header class="technique-card__heading">
        <svg class="technique-card__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPath}</svg>
        <h3>${escapeHtml(techniqueTitle(entry))}</h3>
      </header>
      <div class="technique-card__meta">
        ${parts.newChip}${parts.saveChip}
        <span class="technique-card__badge">Источник: ${escapeHtml(source)}</span>
        <span class="technique-card__badge">Уровень ${entry.minimumMonkLevel}</span>
        <span class="technique-card__badge">Активация: ${escapeHtml(activationLabel(entry.activation))}</span>
        <span class="technique-card__badge">Стоимость: ${escapeHtml(paymentLabel(entry.payment))}</span>
      </div>
      <p class="technique-card__description">${escapeHtml(entry.trigger)}</p>
      <details><summary>Подробнее</summary>
        <p class="technique-card__description">${escapeHtml(entry.description)}</p>
        <p><strong>Оригинал и источник:</strong> ${escapeHtml(entry.nameEn)} · ${escapeHtml(entry.sourceRevision)}</p>
      </details>
      <div class="technique-card__state">${parts.editControl}</div>
      ${parts.useControl}
      ${parts.workspaceHint}
    </article>
  `;
}

function renderSaraTechniqueHud({ derived, view, modes, levelUpPending }) {
  const ki = derived.ki ?? {};
  return `<div class="hud sara-technique-hud">
    <header class="sara-tab-heading"><h2>Техники</h2>
      <div class="res">
        <span class="chip gold">Ци <b>${escapeHtml(ki.current ?? "—")}</b>/${escapeHtml(ki.maximum ?? "—")}</span>
        <span class="chip">ХП <b>${escapeHtml(derived.currentHitPoints ?? "—")}</b>/${escapeHtml(derived.maxHitPoints ?? "—")}</span>
        <span class="chip save technique-dc-chip">СЛ техник ${derived.monk.techniqueSaveDc} <small>${derived.monk.techniqueSaveDc > derived.racialSaveDc ? "с Поясом" : "без Пояса"}</small></span>
      </div>
    </header>
    <nav class="modes sara-subtabs" aria-label="Разделы техник">
      ${modes.map(([id, label]) => `<button type="button" class="${view.mode === id ? "sel" : ""}"
        data-technique-tab="${id}" aria-selected="${view.mode === id}">${label}${id === "prepare" && levelUpPending ? ` <span class="dot" aria-hidden="true">●</span>` : ""}</button>`).join("")}
    </nav>
  </div>`;
}

function renderMineTechniqueRow(entry, character, derived, expanded) {
  const parts = techniqueParts(entry, character, null, derived);
  const detailsId = `technique-details-${escapeHtml(entry.id)}`;
  return `
    <article class="technique-card technique-card--row technique-card--selected tcard mine" data-technique-card
      data-technique-id="${escapeHtml(entry.id)}" data-available="${parts.availability.available}"
      data-effective="${parts.isEffective}" data-source="${entry.sourceId === "laserllama-core" ? "core" : "expanded"}"
      data-target-save="${getTechniqueTargetSave(entry.id) ?? "none"}" data-level="${entry.minimumMonkLevel}"
      data-type="${escapeHtml(entry.category)}" data-selected="true">
      <button type="button" class="technique-row__toggle r" data-technique-toggle="${escapeHtml(entry.id)}"
        aria-expanded="${expanded ? "true" : "false"}" aria-controls="${detailsId}">
        <span class="tt">
          <span class="technique-row__title">${escapeHtml(techniqueTitle(entry))}</span>
          <span class="technique-card__badge">Активация: ${escapeHtml(activationLabel(entry.activation))}</span>
        </span>
        <span class="sub technique-card__meta">
          <span class="technique-card__badge">Стоимость: ${escapeHtml(paymentLabel(entry.payment))}</span>
          ${parts.saveChip}
        </span>
        <span class="sum technique-row__essence">${escapeHtml(firstSentence(entry.description))}</span>
      </button>
      <div id="${detailsId}" class="technique-row__details det" ${expanded ? "" : "hidden"}>
        <p class="technique-card__description">${escapeHtml(entry.description)}</p>
        ${entry.trigger ? `<p class="technique-card__description">Когда: ${escapeHtml(entry.trigger)}</p>` : ""}
        ${parts.workspaceHint}
        ${parts.useControl}
      </div>
    </article>`;
}

function renderSaraPrepareList({ entries, character, draft, derived, ordinaryIds, limit, query }) {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const signatureIds = Object.values(character.monk?.signatureTechniqueSlots ?? {}).filter(Boolean);
  const current = draft ? draft.ordinaryTechniqueIds : ordinaryIds;
  const card = (id, cardDraft) => byId.has(id)
    ? renderTechniqueCard(byId.get(id), character, cardDraft, derived) : "";
  const level = Number(character.profile?.level ?? 1);
  const canPick = Boolean(draft) && current.length < limit;
  const pool = canPick
    ? entries.filter((entry) => Number(entry.minimumMonkLevel) <= level &&
      !current.includes(entry.id) && !signatureIds.includes(entry.id))
    : [];
  return `<div class="technique-list" data-technique-list>
    <h2>Выбрано</h2>${current.map((id) => card(id, draft)).join("")}
    <h2>Подклассовые (меняются отдельно)</h2>${signatureIds.map((id) => card(id, null)).join("")}
    ${canPick ? `<h2>Доступны для выбора</h2>
      <input type="search" data-technique-view="searchQuery" value="${escapeHtml(query)}" placeholder="Поиск" aria-label="Поиск техник">
      ${pool.map((entry) => card(entry.id, draft)).join("")}` : ""}
  </div>`;
}

function renderSignatureSelects(character, draft) {
  const level = Number(character.profile?.level ?? 1);
  return [3, 5, 9].filter((slotLevel) => level >= slotLevel).map((slotLevel) => {
    const slot = `open-hand:${slotLevel}`;
    const currentId = draft?.signatureTechniqueSlots[slot] ?? character.monk.signatureTechniqueSlots[slot] ?? "";
    const choices = MONK_TECHNIQUES.filter((entry) =>
      (entry.eligibleStrike || entry.id === currentId) && entry.minimumMonkLevel <= level);
    return `<label class="field-label">Техника подкласса · уровень ${slotLevel}<select class="input" data-signature-slot="${slot}" ${draft ? "" : "disabled"}>
      ${choices.map((entry) => `<option value="${escapeHtml(entry.id)}" ${entry.id === currentId ? "selected" : ""}>${escapeHtml(techniqueTitle(entry))}</option>`).join("")}
    </select></label>`;
  }).join("");
}

function renderTechniqueChoices(character, draft) {
  const before = selectedIds(character);
  const changedChoices = [
    ...draft.ordinaryTechniqueIds,
    ...Object.values(draft.signatureTechniqueSlots)
  ].filter((id) => !before.has(id));
  return changedChoices.map((id) => {
    const choice = draft.techniqueChoices[id] ?? {};
    if (id === "ll-monk:divine-light") {
      const selected = choice.clericCantripIds ?? [];
      return `<fieldset class="technique-choice">
        <legend>Сияние божества — выберите два разных заговора</legend>
        ${[0, 1].map((index) => `<label class="field-label">Заговор ${index + 1}
          <select class="input" data-technique-choice="divine-light:${index}">
            <option value="">Выберите</option>
            ${CLERIC_CANTRIPS.map((spell) => `<option value="${escapeHtml(spell.id)}" ${selected[index] === spell.id ? "selected" : ""}>${escapeHtml(spellTitle(spell.name))}</option>`).join("")}
          </select>
        </label>`).join("")}
      </fieldset>`;
    }
    if (id === "ll-monk:warrior-adept") {
      return `<label class="field-label technique-choice">Воинский адепт — выберите один стиль
        <select class="input" data-technique-choice="warrior-adept">
          <option value="">Выберите стиль</option>
          ${WARRIOR_ADEPT_STYLES.map((style) => `<option value="${escapeHtml(style.id)}" ${choice.styleId === style.id ? "selected" : ""}>${escapeHtml(subchoiceLabel(style.id))}</option>`).join("")}
        </select>
      </label>`;
    }
    return "";
  }).join("");
}

export function renderTechniquesPanel(character) {
  const panel = document.getElementById("techniquesPanel");
  if (!panel) return;
  if (character.profile?.id !== "sara-velaris") {
    panel.replaceChildren();
    return;
  }
  const derived = getDerivedStats(character);
  const context = getSessionContext();
  const sessionKey = getSessionKey(context);
  const draftState = pendingDrafts.get(sessionKey);
  const draft = draftState?.draft ?? null;
  const draftIsStale = Boolean(draftState && draftState.baseRevision !== context.stateRevision);
  const view = getTechniqueView(character, sessionKey);
  const query = view.searchQuery;
  const sourceFilter = view.source;
  const typeFilter = view.type;
  const entries = MONK_TECHNIQUES;
  const entitlements = (character.monk?.replacementEntitlements ?? [])
    .filter((event) => eligibleEntitlement(event, character));
  const entitlementId = view.entitlementEventId;
  const entitlement = entitlements.find((event) => event.id === entitlementId) ?? entitlements[0] ?? null;
  const level = Number(character.profile?.level ?? 1);
  const ordinaryLimit = Number(derived.monk.ordinaryTechniqueLimit);
  const processedLevel = Number(character.monk?.processedLevel ?? level);
  const levelUpPending = level > processedLevel;
  const levelUpEntitlement = entitlements.find((event) => event.type === "level-up") ?? null;
  const earnedSlots = Math.max(0, ordinaryLimit - derivedTechniqueLimit({ profile: { level: processedLevel } }));
  const newLevelTitles = entries.filter((entry) => Number(entry.minimumMonkLevel) === level).map(techniqueTitle).join(", ");
  if (levelUpPending && levelUpEntitlement && !view.entitlementEventId) {
    view.entitlementEventId = levelUpEntitlement.id;
  }
  const thirdEye = character.monk?.techniqueRuntime?.["ll-monk:awaken-the-third-eye"] ?? {};
  const ordinaryIds = character.monk?.ordinaryTechniqueIds ?? [];
  const techniqueModes = [
    ["mine", "Шпаргалка"],
    ["catalog", "Справочник"],
    ["prepare", "Подготовка"],
  ];
  const signatureCount = Object.values(character.monk?.signatureTechniqueSlots ?? {})
    .filter(Boolean).length;
  const selectedForMine = selectedIds(character);
  const mineSaveIds = TARGET_SAVE_ORDER.filter((id) =>
    [...selectedForMine].some((selectedId) => getTechniqueTargetSave(selectedId) === id));
  const mineGroups = groupMineTechniques(entries, selectedForMine);
  const draftReasons = draft && !draftIsStale ? validateTechniqueDraft(character, draft, context) : [];
  const baseIds = new Set(draft?.baseOrdinaryTechniqueIds ?? []);
  const addedCount = draft ? draft.ordinaryTechniqueIds.filter((id) => !baseIds.has(id)).length : 0;
  const removedCount = draft ? [...baseIds].filter((id) => !draft.ordinaryTechniqueIds.includes(id)).length : 0;
  const editLabel = levelUpPending && levelUpEntitlement ? `Оформить ${level} уровень`
    : entitlement ? "Редактировать выбор" : "Нет права на замену";
  const listMarkup = view.mode === "mine"
    ? `<div class="technique-groups" data-technique-list>${mineGroups.length
        ? mineGroups.map((group) => `<section class="technique-group" data-technique-group="${group.id}">
            <h2>${group.label}</h2>
            ${group.entries.map((entry) => renderMineTechniqueRow(entry, character, derived, view.expandedIds.has(entry.id))).join("")}
          </section>`).join("")
        : `<p class="sara-empty-state">Выбранных техник пока нет.</p>`}</div>`
    : view.mode === "catalog"
      ? `<div class="technique-list" data-technique-list>${entries.map((entry) => renderTechniqueCard(entry, character, draft, derived)).join("")}</div>`
      : renderSaraPrepareList({ entries, character, draft, derived, ordinaryIds, limit: ordinaryLimit, query });
  const markup = `
    ${renderSaraTechniqueHud({ derived, view, modes: techniqueModes, levelUpPending })}
    <div class="main sara-technique-main">
    <p class="note sara-technique-summary">Обычные ${ordinaryIds.length}/${ordinaryLimit} · подклассовые ${signatureCount}</p>
    <section class="sara-technique-mine" data-technique-mine-controls ${view.mode === "mine" ? "" : "hidden"}>
      <h2>Против врага: у кого слабый спасбросок?</h2>
      <div class="technique-controls chips">
        <button type="button" class="sara-chip${view.targetSave === "all" ? " sel" : ""}" data-technique-target-save="all" aria-pressed="${view.targetSave === "all"}">Все</button>
        ${mineSaveIds.map((id) => `<button type="button" class="sara-chip${view.targetSave === id ? " sel" : ""}" data-technique-target-save="${id}" aria-pressed="${view.targetSave === id}">${TARGET_SAVE_LABELS[id]}</button>`).join("")}
      </div>
    </section>
    <section class="sara-technique-catalog" data-technique-catalog-controls ${view.mode === "catalog" ? "" : "hidden"}>
      <input type="search" data-technique-view="searchQuery" value="${escapeHtml(query)}" placeholder="Поиск по названию или описанию" aria-label="Поиск техник">
      <div class="technique-controls chips">
        ${[["all", "Все"], ["selected", "Выбраны"], ["available", "Доступны сейчас"]].map(([id, label]) =>
          `<button type="button" class="sara-chip${view.filter === id ? " sel" : ""}" data-technique-filter="${id}" aria-pressed="${view.filter === id}">${label}</button>`).join("")}
        ${[["all", `Все ${entries.length}`], ["le13", `До 13 ур. (${entries.filter((e) => Number(e.minimumMonkLevel) <= 13).length})`], ["ge18", `С 18 ур. (${entries.filter((e) => Number(e.minimumMonkLevel) >= 18).length})`]].map(([id, label]) =>
          `<button type="button" class="sara-chip${view.levelFilter === id ? " sel" : ""}" data-technique-level="${id}" aria-pressed="${view.levelFilter === id}">${label}</button>`).join("")}
      </div>
      <details class="fold technique-card__status"><summary>О каталоге</summary>
        <p>Зафиксированная версия: ${escapeHtml(MONK_RULESET_PROVENANCE.rulesetId)}; авторская пометка последнего найденного анонса — ${escapeHtml(MONK_RULESET_PROVENANCE.latestAuthorAnnouncement)}, версия страницы отдельно не подтверждена.</p>
        <p><a href="${MONK_RULESET_PROVENANCE.sources.core}" target="_blank" rel="noopener noreferrer">Основной каталог</a> · <a href="${MONK_RULESET_PROVENANCE.sources.expanded}" target="_blank" rel="noopener noreferrer">Дополнение</a>.</p>
        <p>Каталог ${MONK_TECHNIQUES.length} техник. Записи старших уровней доступны для чтения, но не применения.</p>
      </details>
    </section>
    <section class="sara-technique-preparation" data-technique-preparation-controls ${view.mode === "prepare" ? "" : "hidden"}>
    <div class="row">
      <div class="cntbox"><span>Обычные техники</span><b>${draft ? draft.ordinaryTechniqueIds.length : ordinaryIds.length} / ${ordinaryLimit}</b></div>
      ${entitlements.length && !draft ? `<label class="field-label">Основание<select class="input" data-technique-view="entitlementEventId">
        ${entitlements.map((event) => `<option value="${escapeHtml(event.id)}" ${event.id === entitlement?.id ? "selected" : ""}>${escapeHtml(event.type === "rest" ? "Долгий отдых" : `Уровень ${event.level}`)}</option>`).join("")}
      </select></label>` : ""}
      ${draft ? `<button type="button" class="gold" data-technique-commit ${draftReasons.length || draftIsStale ? "disabled" : ""}>Подтвердить замену</button>
        <button type="button" data-technique-cancel>Отменить черновик</button>` :
        `<button type="button" class="${levelUpPending && levelUpEntitlement ? "gold" : ""}" data-technique-edit ${entitlement ? "" : "disabled"}>${editLabel}</button>`}
    </div>
    ${levelUpPending ? `<div class="tbanner sara-status" role="status"><b>Повышение до ${level} уровня не оформлено.</b> Правило: новых обычных слотов ${earnedSlots}, дополнительных замен не больше ${LEVEL_UP_EXTRA_REPLACEMENTS}, подклассовые слоты не меняются.${newLevelTitles ? ` Новые техники ${level} уровня: ${escapeHtml(newLevelTitles)}.` : ""}</div>` : ""}
    ${levelUpPending && !levelUpEntitlement ? `<p class="technique-card__status" role="status">Запись права на оформление ${level} уровня отсутствует. Приложение не создаёт её автоматически.</p>` : ""}
    ${draft ? `<p class="technique-card__status">Предпросмотр не тратит право на замену. Изменения вступят в силу только после подтверждения.</p>` : ""}
    ${draft ? `<p class="technique-card__status" data-technique-draft-hint>Нужно: ${ordinaryLimit} обычных техник, сейчас ${draft.ordinaryTechniqueIds.length}; новых ${addedCount}, убрано ${removedCount}.${draftReasons.length ? " " + escapeHtml(draftReasons.slice(0, 3).join(" ")) : ""}</p>` : ""}
    ${draftState && draftState.baseRevision !== context.stateRevision ? `<p class="technique-card__status" role="alert">Персонаж изменился. Черновик сохранён, но требует повторной проверки.
      <button type="button" data-technique-rebuild>Пересобрать черновик</button>
      <button type="button" data-technique-cancel>Отменить черновик</button></p>` : ""}
    ${draft ? `<div class="technique-controls technique-signatures">${renderSignatureSelects(character, draft)}</div>` : ""}
    ${draft ? `<div class="technique-controls">${renderTechniqueChoices(character, draft)}</div>` : ""}
    </section>
    ${thirdEye.awakenThirdEyePending ? `<section class="sara-status" role="status">
      <p>Требуется вручную подтвердить завершение минутной медитации. 8 ци уже потрачены; прерывание не возмещает их.</p>
      <button type="button" data-awaken-complete>Подтвердить завершение медитации</button>
    </section>` : ""}
    ${thirdEye.awakenThirdEyeActive ? `<section class="sara-status" role="status">
      <p>${escapeHtml(featureTitle("Foresight"))} действует до 8 часов. Текущий максимум ци уменьшен на 8; эффекты отмечаются вручную.</p>
      <button type="button" data-awaken-end>Завершить эффект вручную</button>
    </section>` : ""}
    ${listMarkup}
    <p class="sara-empty-state" data-technique-empty hidden>Нет записей по текущему представлению. Проверьте подготовленные техники или фильтры.</p>
    <p class="technique-card__status" data-technique-editor-status role="status"></p>
    ${view.mode === "mine"
      ? `<p class="technique-card__status">Сияние божества: доступные заговоры — ${CLERIC_CANTRIPS.map((spell) => escapeHtml(spellTitle(spell.name))).join(", ")}.</p>`
      : `<details class="sara-details"><summary>Дополнительные стили и заговоры</summary>
      <section class="panel-section"><h3>Воинский адепт — стили</h3>
        <div class="technique-list">${WARRIOR_ADEPT_STYLES.map((style) => {
          const presentation = fightingStylePresentation(style);
          return `<article class="technique-card"><h4>${escapeHtml(presentation.title)}</h4><p>${escapeHtml(presentation.prerequisites.join("; ") || "без предварительных требований")}</p><p>${escapeHtml(presentation.text)}</p><details><summary>Оригинал и источник</summary><p>${escapeHtml(style.name)} · Alternate Monk</p></details></article>`;
        }).join("")}</div>
      </section>
      <p class="technique-card__status">Сияние божества: доступные заговоры — ${CLERIC_CANTRIPS.map((spell) => escapeHtml(spellTitle(spell.name))).join(", ")}.</p>
    </details>`}
    </div>
  `;
  setPanelMarkup(panel, markup, "sara-velaris");
  panel.dataset.techniqueMode = view.mode;
  filterTechniqueCards(panel, view);
  if (draftIsStale) {
    panel.querySelectorAll("[data-technique-draft], [data-signature-slot], [data-technique-choice], [data-technique-commit]")
      .forEach((control) => { control.disabled = true; });
  }
  if (!panel.dataset.viewBound) {
    panel.addEventListener("input", (event) => {
      const field = event.target.closest("[data-technique-view='searchQuery']");
      if (!field || event.isComposing || event.target.isComposing) return;
      const currentContext = getSessionContext();
      const currentView = getTechniqueView(getState(), getSessionKey(currentContext));
      currentView.searchQuery = field.value;
      filterTechniqueCards(panel, currentView);
    });
    panel.addEventListener("compositionend", (event) => {
      const field = event.target.closest("[data-technique-view='searchQuery']");
      if (!field) return;
      const currentView = getTechniqueView(getState(), getSessionKey(getSessionContext()));
      currentView.searchQuery = field.value;
      filterTechniqueCards(panel, currentView);
    });
    panel.addEventListener("change", (event) => {
      const field = event.target.closest("select[data-technique-view]");
      if (!field) return;
      const currentContext = getSessionContext();
      const currentView = getTechniqueView(getState(), getSessionKey(currentContext));
      currentView[field.dataset.techniqueView] = field.value;
      renderTechniquesPanel(getState());
    });
    panel.dataset.viewBound = "true";
  }
  if (!panel.dataset.editorBound) {
    panel.addEventListener("click", (event) => {
      const target = event.target.closest("button");
      if (!target || !panel.contains(target) || !target.isConnected ||
          document.querySelector(".page")?.dataset.screen !== "sheet" ||
          target.closest("[hidden]")) return;
      const currentContext = getSessionContext();
      const currentState = getState();
      const key = getSessionKey(currentContext);
      const status = panel.querySelector("[data-technique-editor-status]");
      if (target.matches("[data-technique-use]")) {
        const opened = openSaraTechniqueApplication(target.dataset.techniqueUse, target);
        if (!opened.ok && status) status.textContent = opened.reason;
        return;
      }
      if (target.matches("[data-technique-toggle]")) {
        const view = getTechniqueView(currentState, key);
        const id = target.dataset.techniqueToggle;
        if (view.expandedIds.has(id)) view.expandedIds.delete(id);
        else view.expandedIds.add(id);
        renderTechniquesPanel(currentState);
        return;
      }
      if (target.matches("[data-technique-target-save]")) {
        getTechniqueView(currentState, key).targetSave = target.dataset.techniqueTargetSave;
        renderTechniquesPanel(currentState);
        return;
      }
      if (target.matches("[data-technique-filter]")) {
        getTechniqueView(currentState, key).filter = target.dataset.techniqueFilter;
        renderTechniquesPanel(currentState);
        return;
      }
      if (target.matches("[data-technique-level]")) {
        getTechniqueView(currentState, key).levelFilter = target.dataset.techniqueLevel;
        renderTechniquesPanel(currentState);
        return;
      }
      if (target.matches("[data-technique-draft]")) {
        if (applyDraftToggle(pendingDrafts.get(key), target.dataset.techniqueDraft,
          target.dataset.desired, currentContext.stateRevision)) {
          renderTechniquesPanel(currentState);
        }
        return;
      }
      if (target.matches("[data-technique-tab]")) {
        getTechniqueView(currentState, key).mode = target.dataset.techniqueTab;
        renderTechniquesPanel(currentState);
        return;
      }
      if (target.matches("[data-technique-edit]")) {
        const available = (currentState.monk?.replacementEntitlements ?? [])
          .filter((item) => eligibleEntitlement(item, currentState));
        const currentView = getTechniqueView(currentState, key);
        const currentEntitlement = available.find((item) => item.id === currentView.entitlementEventId) ?? available[0];
        if (!currentEntitlement) return;
        pendingDrafts.set(key, {
          baseRevision: currentContext.stateRevision,
          draft: createTechniqueDraft(currentState, currentContext, currentEntitlement)
        });
        renderTechniquesPanel(currentState);
        return;
      }
      if (target.matches("[data-technique-cancel]")) {
        pendingDrafts.delete(key);
        renderTechniquesPanel(currentState);
        return;
      }
      if (target.matches("[data-technique-rebuild]")) {
        const available = (currentState.monk?.replacementEntitlements ?? [])
          .filter((item) => eligibleEntitlement(item, currentState));
        const selectedEntitlement = available.find((item) =>
          item.id === pendingDrafts.get(key)?.draft?.entitlementEventId);
        const entitlement = selectedEntitlement ?? available[0];
        if (!entitlement) {
          if (status) status.textContent = "Право на замену больше недоступно; черновик сохранён. Отмените его или выберите другое доступное право.";
          return;
        }
        pendingDrafts.set(key, {
          baseRevision: currentContext.stateRevision,
          draft: createTechniqueDraft(currentState, currentContext, entitlement)
        });
        renderTechniquesPanel(currentState);
        return;
      }
      if (target.matches("[data-awaken-complete]")) {
        const result = completeAwakenThirdEyeMeditation(
          currentContext,
          globalThis.crypto?.randomUUID?.() ?? `third-eye-complete-${Date.now()}`
        );
        if (result.status !== "applied" && status) status.textContent = result.reason;
        else if (result.status === "applied" && !result.persistence.ok && status) {
          status.textContent = "Медитация завершена в памяти, но сохранение не удалось.";
        }
      }
      if (target.matches("[data-awaken-end]")) {
        const result = endAwakenThirdEye(
          currentContext,
          globalThis.crypto?.randomUUID?.() ?? `third-eye-end-${Date.now()}`
        );
        if (result.status !== "applied" && status) status.textContent = result.reason;
        else if (result.status === "applied" && !result.persistence.ok && status) {
          status.textContent = "Эффект завершён в памяти, но сохранение не удалось.";
        }
      }
      if (target.matches("[data-technique-commit]")) {
        askConfirmation({
          title: "Потратить право на замену?",
          message: "Выбранный набор будет применён, право на замену будет потрачено. Отменить это действие нельзя.",
          confirmLabel: "Подтвердить замену",
          cancelLabel: "Назад",
        }, (confirmed) => {
          if (!confirmed) return;
          const freshContext = getSessionContext();
          const freshState = getState();
          const pending = pendingDrafts.get(key);
          if (!pending) return;
          if (pending.baseRevision !== freshContext.stateRevision) {
            if (status) status.textContent =
              "Персонаж изменился. Черновик сохранён, но требует повторной проверки.";
            return;
          }
          const result = applyTechniqueDraft(freshState, pending.draft, freshContext);
          if (result.status !== "applied") {
            if (status) status.textContent = result.reasons.join(" ");
            return;
          }
          const applied = updateSessionState(freshContext, () => result.state, {
            operationId: `technique-draft:${pending.draft.entitlementEventId}`
          });
          if (applied.status !== "applied") {
            if (status) status.textContent = applied.reason;
            return;
          }
          pendingDrafts.delete(key);
          if (!applied.persistence.ok && status) {
            status.textContent = "Выбор применён в памяти, но не сохранён. Повторите сохранение.";
          }
        });
        return;
      }
    });
    panel.addEventListener("change", (event) => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement) ||
          !target.isConnected || document.querySelector(".page")?.dataset.screen !== "sheet" ||
          target.closest("[hidden]")) return;
      const context = getSessionContext();
      const pending = pendingDrafts.get(getSessionKey(context));
      if (!pending || pending.baseRevision !== context.stateRevision) return;
      if (target.matches("[data-technique-draft]")) {
        const id = target.dataset.techniqueDraft;
        const values = pending.draft.ordinaryTechniqueIds;
        pending.draft.ordinaryTechniqueIds = target.dataset.desired === "select"
          ? [...values, id]
          : values.filter((value) => value !== id);
      } else if (target.matches("[data-signature-slot]")) {
        pending.draft.signatureTechniqueSlots[target.dataset.signatureSlot] = target.value;
      } else if (target.matches("[data-technique-choice]")) {
        const [choiceId, index] = target.dataset.techniqueChoice.split(":");
        pending.draft.techniqueChoices[`ll-monk:${choiceId}`] ??= {};
        if (choiceId === "divine-light") {
          const choices = [...(pending.draft.techniqueChoices["ll-monk:divine-light"].clericCantripIds ?? [])];
          choices[Number(index)] = target.value;
          pending.draft.techniqueChoices["ll-monk:divine-light"].clericCantripIds = choices;
        } else if (choiceId === "warrior-adept") {
          pending.draft.techniqueChoices["ll-monk:warrior-adept"].styleId = target.value;
        }
      }
    });
    panel.dataset.editorBound = "true";
  }
}

function derivedTechniqueLimit(character) {
  const level = Number(character.profile?.level ?? 1);
  return level === 1 ? 0 : level <= 4 ? 3 : level <= 6 ? 4 :
    level <= 8 ? 5 : level <= 10 ? 6 : level <= 12 ? 7 : level <= 14 ? 8 :
      level <= 17 ? 9 : 10;
}

export function clearTechniqueDrafts(characterId) {
  for (const key of pendingDrafts.keys()) {
    if (key.startsWith(`${characterId}:`)) pendingDrafts.delete(key);
  }
  for (const key of techniqueViews.keys()) {
    if (key.startsWith(`${characterId}:`)) techniqueViews.delete(key);
  }
}

export function hasChangedTechniqueDraft(context) {
  const pending = pendingDrafts.get(getSessionKey(context));
  if (!pending) return false;
  const draft = pending.draft;
  return JSON.stringify(draft.ordinaryTechniqueIds) !== JSON.stringify(draft.baseOrdinaryTechniqueIds) ||
    JSON.stringify(draft.signatureTechniqueSlots) !== JSON.stringify(draft.baseSignatureTechniqueSlots) ||
    JSON.stringify(draft.techniqueChoices) !== JSON.stringify(draft.baseTechniqueChoices);
}
