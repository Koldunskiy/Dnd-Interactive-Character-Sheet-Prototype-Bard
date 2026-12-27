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
import { icon } from "./icons.js";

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
  const matchesActivation = !view.activation || view.activation === "all" ||
    card.activationGroup === view.activation;
  return matchesQuery && matchesSource && matchesType && matchesSelection &&
    matchesAvailability && matchesLevel && matchesTargetSave && matchesActivation;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#039;");
}

function getSessionKey(context) {
  return `${context.characterId}:${context.sessionGeneration}`;
}

function getTechniqueView(character, key, kind = "mine") {
  const viewKey = `${key}|${kind}`;
  if (!techniqueViews.has(viewKey)) {
    techniqueViews.set(viewKey, {
      searchQuery: character.ui?.techniques?.searchQuery ?? "",
      source: character.ui?.techniques?.source ?? "all",
      type: character.ui?.techniques?.type ?? "all",
      filter: character.ui?.techniques?.filter ?? "all",
      entitlementEventId: character.ui?.techniques?.entitlementEventId ?? "",
      mode: "mine",
      levelFilter: "all",
      targetSave: "all",
      activation: "all",
      expandedIds: new Set()
    });
  }
  return techniqueViews.get(viewKey);
}

function filterTechniqueCards(panel, view) {
  let visibleCount = 0;
  let totalCount = 0;
  panel.querySelectorAll("[data-technique-card]").forEach((card) => {
    totalCount += 1;
    const visible = matchesTechniqueFilters({
      text: card.textContent,
      source: card.dataset.source,
      type: card.dataset.type,
      selected: card.dataset.selected,
      available: card.dataset.available,
      level: card.dataset.level,
      targetSave: card.dataset.targetSave,
      activationGroup: card.dataset.activationGroup,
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
  const count = panel.querySelector("[data-technique-count]");
  if (count) count.textContent = `Найдено ${visibleCount} из ${totalCount}`;
}

function selectedIds(character) {
  return new Set([
    ...(character.monk?.ordinaryTechniqueIds ?? []),
    ...Object.values(character.monk?.signatureTechniqueSlots ?? {})
  ]);
}

const ACTIVATION_ICONS = {
  hit: "fist",
  reaction: "react",
  "bonus-action": "wind",
  action: "swords",
  passive: "moon",
  "after-roll": "d20",
  "on-miss": "react",
  "replace-attack": "swords",
};

function activationGroupId(activation) {
  const group = MINE_GROUPS.find((candidate) => candidate.activations.includes(activation));
  return group ? group.id : "other";
}

function techniqueIconName(entry) {
  if (entry.category === "choice") return "plus";
  return ACTIVATION_ICONS[entry.activation] ?? "ki";
}

function techniqueParts(entry, character, derived) {
  const availability = getTechniqueAvailability(character, entry);
  const isSelected = selectedIds(character).has(entry.id);
  const isEffective = isTechniqueEffectivelySelected(character, entry.id);
  const targetSaveId = getTechniqueTargetSave(entry.id);
  const saveChip = targetSaveId
    ? `<span class="tx-badge tx-badge--save">Спасбросок цели: ${TARGET_SAVE_LABELS[targetSaveId]} · СЛ ${derived.monk.techniqueSaveDc}</span>`
    : "";
  const isStrikeFollowUp = Boolean(entry.eligibleStrike);
  const isRollAmendment = ["ll-monk:mantle-of-courtesy", "ll-monk:indomitable-spirit"].includes(entry.id);
  const isUnroutedRollContinuation = entry.activation === "on-miss" && entry.id === "ll-monk:seeking-strike";
  const useControl = !isStrikeFollowUp && !BATTLE_WORKSPACE_TECHNIQUES.has(entry.id) &&
    !isRollAmendment && !isUnroutedRollContinuation && isEffective && availability.available &&
    (entry.category !== "passive" || entry.id === "ll-monk:heavenly-step")
    ? `<button type="button" class="primary" data-technique-use="${escapeHtml(entry.id)}"
        data-workspace-invoker="technique-use:${escapeHtml(entry.id)}">Применить</button>`
    : "";
  const battleHint = entry.activation === "reaction" ? "В бою: в разделе «По мне атакуют»"
    : entry.activation === "bonus-action" ? "В бою: в разделе «Бонусное действие»"
      : "В бою: в разделе «Другое действие»";
  const hintText = isStrikeFollowUp
    ? "В бою: после попадания, на панели удара"
    : isRollAmendment
      ? "Доступна только как продолжение подходящего физического броска."
      : isUnroutedRollContinuation
        ? "Требует записи подходящего промаха; отдельный запуск недоступен, так как продолжение промаха не подключено."
        : BATTLE_WORKSPACE_TECHNIQUES.has(entry.id) ? battleHint : "";
  const statusText = isSelected
    ? isEffective
      ? "Выбрана · действует"
      : `Сохранена, но недоступна: ${availability.reason ?? "проверьте требования"}`
    : availability.available ? "Доступна" : String(availability.reason ?? "");
  const newChip = entry.minimumMonkLevel === 13 && Number(character.profile?.level) === 13
    ? `<span class="tx-badge tx-badge--new">новая · 13 ур.</span>` : "";
  return { availability, isSelected, isEffective, useControl, hintText, statusText, saveChip, newChip };
}

export function renderTechniqueCard(entry, character, derived, options) {
  const { context, draft = null, expanded = false, signatureIds = new Set(), canPick = false } = options;
  const isBook = context === "book";
  const parts = techniqueParts(entry, character, derived);
  const level = Number(character.profile?.level ?? 1);
  const meetsLevel = Number(entry.minimumMonkLevel) <= level;
  const draftIds = draft?.ordinaryTechniqueIds ?? [];
  const isSignature = signatureIds.has(entry.id);
  const selectedNow = isBook && draft
    ? draftIds.includes(entry.id) || isSignature
    : parts.isSelected;
  const detailsId = `technique-details-${context}-${escapeHtml(entry.id)}`;
  const badges = [
    parts.newChip,
    `<span class="tx-badge tx-badge--act">Активация: ${escapeHtml(activationLabel(entry.activation))}</span>`,
    `<span class="tx-badge">Стоимость: ${escapeHtml(paymentLabel(entry.payment))}</span>`,
    isBook ? `<span class="tx-badge">Уровень ${entry.minimumMonkLevel}</span>` : "",
    parts.saveChip,
    isSignature ? `<span class="tx-badge">Подклассовая</span>` : "",
    isBook && !meetsLevel ? `<span class="tx-badge tx-badge--lock">С ${entry.minimumMonkLevel} уровня</span>` : "",
  ].join("");
  let action = "";
  if (!isBook) {
    action = parts.useControl ||
      (parts.hintText ? `<span class="tx-card__hint">${escapeHtml(parts.hintText)}</span>` : "");
  } else if (!draft) {
    action = `<span class="tx-card__hint">${escapeHtml(parts.statusText)}</span>`;
  } else if (isSignature) {
    action = `<span class="tx-card__hint">Подклассовая техника меняется отдельно</span>`;
  } else {
    const checked = draftIds.includes(entry.id);
    const disabled = !checked && (!parts.availability.available || !meetsLevel || !canPick);
    action = `<button type="button" class="${checked ? "danger" : "gold"}" data-technique-draft="${escapeHtml(entry.id)}" data-desired="${checked ? "remove" : "select"}" aria-pressed="${checked ? "true" : "false"}" ${disabled ? "disabled" : ""}>${checked ? "Убрать из набора" : "Выбрать"}</button>`;
  }
  return `
    <article class="tx-card${selectedNow ? " is-selected" : ""}" data-technique-card
      data-technique-id="${escapeHtml(entry.id)}" data-available="${parts.availability.available}"
      data-effective="${parts.isEffective}" data-source="${entry.sourceId === "laserllama-core" ? "core" : "expanded"}"
      data-target-save="${getTechniqueTargetSave(entry.id) ?? "none"}" data-level="${entry.minimumMonkLevel}"
      data-type="${escapeHtml(entry.category)}" data-activation-group="${activationGroupId(entry.activation)}"
      data-selected="${selectedNow}">
      <span class="tx-card__icon" aria-hidden="true">${icon(techniqueIconName(entry), { size: "md" })}</span>
      <h3 class="tx-card__title">${escapeHtml(techniqueTitle(entry))}</h3>
      <div class="tx-card__badges">${badges}</div>
      ${entry.trigger ? `<p class="tx-card__meta"><strong>Когда:</strong> ${escapeHtml(entry.trigger)}</p>` : ""}
      <p class="tx-card__summary">${escapeHtml(firstSentence(entry.description))}</p>
      <div class="tx-card__foot">
        ${action}
        <button type="button" class="tx-card__toggle" data-technique-toggle="${escapeHtml(entry.id)}"
          aria-expanded="${expanded ? "true" : "false"}" aria-controls="${detailsId}">${expanded ? "Свернуть" : "Подробнее"}</button>
      </div>
      <div id="${detailsId}" class="tx-card__more" ${expanded ? "" : "hidden"}>
        <p class="tx-card__text">${escapeHtml(entry.description)}</p>
        ${isBook ? `<p class="tx-card__source">Оригинал и источник: ${escapeHtml(entry.nameEn)} · ${escapeHtml(sourceLabel(entry.sourceId))} · ${escapeHtml(entry.sourceRevision)}</p>` : ""}
      </div>
    </article>`;
}

function renderSaraTechniqueHud({ derived, title }) {
  const ki = derived.ki ?? {};
  return `<div class="hud sara-technique-hud">
    <header class="sara-tab-heading"><h2>${escapeHtml(title)}</h2>
      <div class="res">
        <span class="chip gold">Ци <b>${escapeHtml(ki.current ?? "—")}</b>/${escapeHtml(ki.maximum ?? "—")}</span>
        <span class="chip">ХП <b>${escapeHtml(derived.currentHitPoints ?? "—")}</b>/${escapeHtml(derived.maxHitPoints ?? "—")}</span>
        <span class="chip save technique-dc-chip">СЛ техник ${derived.monk.techniqueSaveDc} <small>${derived.monk.techniqueSaveDc > derived.racialSaveDc ? "с Поясом" : "без Пояса"}</small></span>
      </div>
    </header>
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

function buildTechniqueScreen(character, kind) {
  const derived = getDerivedStats(character);
  const context = getSessionContext();
  const sessionKey = getSessionKey(context);
  const draftState = pendingDrafts.get(sessionKey);
  const draft = draftState?.draft ?? null;
  const draftIsStale = Boolean(draftState && draftState.baseRevision !== context.stateRevision);
  const view = getTechniqueView(character, sessionKey, kind);
  const level = Number(character.profile?.level ?? 1);
  const ordinaryLimit = Number(derived.monk.ordinaryTechniqueLimit);
  const ordinaryIds = character.monk?.ordinaryTechniqueIds ?? [];
  const signatureCount = Object.values(character.monk?.signatureTechniqueSlots ?? {})
    .filter(Boolean).length;
  return {
    derived, context, sessionKey, draftState, draft, draftIsStale, view,
    level, ordinaryLimit, ordinaryIds, signatureCount
  };
}

function rerenderTechniquePanel(kind, state) {
  if (kind === "book") renderTechniqueBookPanel(state);
  else renderTechniquesPanel(state);
}

export function renderTechniquesPanel(character) {
  const panel = document.getElementById("techniquesPanel");
  if (!panel) return;
  if (character.profile?.id !== "sara-velaris") {
    panel.replaceChildren();
    return;
  }
  const screen = buildTechniqueScreen(character, "mine");
  const { derived, view, ordinaryLimit, ordinaryIds, signatureCount } = screen;
  view.mode = "mine";
  const entries = MONK_TECHNIQUES;
  const thirdEye = character.monk?.techniqueRuntime?.["ll-monk:awaken-the-third-eye"] ?? {};
  const selectedForMine = selectedIds(character);
  const mineSaveIds = TARGET_SAVE_ORDER.filter((id) =>
    [...selectedForMine].some((selectedId) => getTechniqueTargetSave(selectedId) === id));
  const mineGroups = groupMineTechniques(entries, selectedForMine);
  const groupsMarkup = mineGroups.length
    ? `<nav class="tx-jump" aria-label="Перейти к разделу">${mineGroups.map((group) =>
        `<a href="#tx-group-${group.id}">${group.label} <b>${group.entries.length}</b></a>`).join("")}</nav>
      <div class="tx-groups" data-technique-list>${mineGroups.map((group) => `<section class="tx-group" id="tx-group-${group.id}" data-technique-group="${group.id}">
          <header class="tx-group__head"><h2>${group.label}</h2><span>${group.entries.length}</span></header>
          <div class="tx-grid">${group.entries.map((entry) => renderTechniqueCard(entry, character, derived, {
            context: "mine",
            expanded: view.expandedIds.has(entry.id),
          })).join("")}</div>
        </section>`).join("")}</div>`
    : `<p class="sara-empty-state">Выбранных техник пока нет.</p>`;
  const markup = `
    ${renderSaraTechniqueHud({ derived, title: "Техники" })}
    <div class="main sara-technique-main">
    <p class="note sara-technique-summary">Обычные ${ordinaryIds.length}/${ordinaryLimit} · подклассовые ${signatureCount}</p>
    <section class="sara-technique-mine" data-technique-mine-controls>
      <h2>Против врага: у кого слабый спасбросок?</h2>
      <div class="technique-controls chips">
        <button type="button" class="sara-chip${view.targetSave === "all" ? " sel" : ""}" data-technique-target-save="all" aria-pressed="${view.targetSave === "all"}">Все</button>
        ${mineSaveIds.map((id) => `<button type="button" class="sara-chip${view.targetSave === id ? " sel" : ""}" data-technique-target-save="${id}" aria-pressed="${view.targetSave === id}">${TARGET_SAVE_LABELS[id]}</button>`).join("")}
      </div>
    </section>
    ${thirdEye.awakenThirdEyePending ? `<section class="sara-status" role="status">
      <p>Требуется вручную подтвердить завершение минутной медитации. 8 ци уже потрачены; прерывание не возмещает их.</p>
      <button type="button" data-awaken-complete>Подтвердить завершение медитации</button>
    </section>` : ""}
    ${thirdEye.awakenThirdEyeActive ? `<section class="sara-status" role="status">
      <p>${escapeHtml(featureTitle("Foresight"))} действует до 8 часов. Текущий максимум ци уменьшен на 8; эффекты отмечаются вручную.</p>
      <button type="button" data-awaken-end>Завершить эффект вручную</button>
    </section>` : ""}
    ${groupsMarkup}
    <p class="sara-empty-state" data-technique-empty hidden>Нет записей по текущему представлению. Проверьте подготовленные техники или фильтры.</p>
    <p class="technique-card__status" data-technique-editor-status role="status"></p>
    <p class="technique-card__status">Сияние божества: доступные заговоры — ${CLERIC_CANTRIPS.map((spell) => escapeHtml(spellTitle(spell.name))).join(", ")}.</p>
    </div>
  `;
  setPanelMarkup(panel, markup, "sara-velaris");
  panel.dataset.techniqueMode = "mine";
  filterTechniqueCards(panel, view);
  bindTechniquePanel(panel, "mine");
}

export function renderTechniqueBookPanel(character) {
  const panel = document.getElementById("techniqueBookPanel");
  if (!panel) return;
  if (character.profile?.id !== "sara-velaris") {
    panel.replaceChildren();
    return;
  }
  const screen = buildTechniqueScreen(character, "book");
  const {
    derived, context, draftState, draft, draftIsStale, view,
    level, ordinaryLimit, ordinaryIds, signatureCount
  } = screen;
  view.mode = "catalog";
  const query = view.searchQuery;
  const entries = MONK_TECHNIQUES;
  const entitlements = (character.monk?.replacementEntitlements ?? [])
    .filter((event) => eligibleEntitlement(event, character));
  const entitlementId = view.entitlementEventId;
  const entitlement = entitlements.find((event) => event.id === entitlementId) ?? entitlements[0] ?? null;
  const processedLevel = Number(character.monk?.processedLevel ?? level);
  const levelUpPending = level > processedLevel;
  const levelUpEntitlement = entitlements.find((event) => event.type === "level-up") ?? null;
  const earnedSlots = Math.max(0, ordinaryLimit - derivedTechniqueLimit({ profile: { level: processedLevel } }));
  const newLevelTitles = entries.filter((entry) => Number(entry.minimumMonkLevel) === level).map(techniqueTitle).join(", ");
  if (levelUpPending && levelUpEntitlement && !view.entitlementEventId) {
    view.entitlementEventId = levelUpEntitlement.id;
  }
  const draftReasons = draft && !draftIsStale ? validateTechniqueDraft(character, draft, context) : [];
  const baseIds = new Set(draft?.baseOrdinaryTechniqueIds ?? []);
  const addedCount = draft ? draft.ordinaryTechniqueIds.filter((id) => !baseIds.has(id)).length : 0;
  const removedCount = draft ? [...baseIds].filter((id) => !draft.ordinaryTechniqueIds.includes(id)).length : 0;
  const editLabel = levelUpPending && levelUpEntitlement ? `Оформить ${level} уровень`
    : entitlement ? "Редактировать выбор" : "Нет права на замену";
  const signatureIds = new Set(Object.values(
    (draft ? draft.signatureTechniqueSlots : character.monk?.signatureTechniqueSlots) ?? {}
  ).filter(Boolean));
  const canPick = Boolean(draft) && draft.ordinaryTechniqueIds.length < ordinaryLimit;
  const cardsMarkup = entries.map((entry) => renderTechniqueCard(entry, character, derived, {
    context: "book",
    draft,
    expanded: view.expandedIds.has(entry.id),
    signatureIds,
    canPick,
  })).join("");
  const markup = `
    ${renderSaraTechniqueHud({ derived, title: "Книга техник" })}
    <div class="main sara-technique-main">
    <p class="note sara-technique-summary">Обычные ${ordinaryIds.length}/${ordinaryLimit} · подклассовые ${signatureCount}</p>
    <section class="sara-technique-preparation" data-technique-preparation-controls>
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
    <section class="sara-technique-catalog" data-technique-catalog-controls>
      <input type="search" data-technique-view="searchQuery" value="${escapeHtml(query)}" placeholder="Поиск по названию или описанию" aria-label="Поиск техник">
      <div class="technique-controls chips">
        ${[["all", "Все"], ["selected", "Выбраны"], ["available", "Доступны сейчас"]].map(([id, label]) =>
          `<button type="button" class="sara-chip${view.filter === id ? " sel" : ""}" data-technique-filter="${id}" aria-pressed="${view.filter === id}">${label}</button>`).join("")}
        ${[["all", `Все ${entries.length}`], ["le13", `До 13 ур. (${entries.filter((e) => Number(e.minimumMonkLevel) <= 13).length})`], ["ge18", `С 18 ур. (${entries.filter((e) => Number(e.minimumMonkLevel) >= 18).length})`]].map(([id, label]) =>
          `<button type="button" class="sara-chip${view.levelFilter === id ? " sel" : ""}" data-technique-level="${id}" aria-pressed="${view.levelFilter === id}">${label}</button>`).join("")}
      </div>
      <div class="technique-controls chips" data-technique-activation-controls>
        ${[["all", "Любая активация"], ...MINE_GROUPS.map((group) => [group.id, group.label])].map(([id, label]) =>
          `<button type="button" class="sara-chip${view.activation === id ? " sel" : ""}" data-technique-activation="${id}" aria-pressed="${view.activation === id}">${label}</button>`).join("")}
      </div>
      <details class="fold technique-card__status"><summary>О каталоге</summary>
        <p>Зафиксированная версия: ${escapeHtml(MONK_RULESET_PROVENANCE.rulesetId)}; авторская пометка последнего найденного анонса — ${escapeHtml(MONK_RULESET_PROVENANCE.latestAuthorAnnouncement)}, версия страницы отдельно не подтверждена.</p>
        <p><a href="${MONK_RULESET_PROVENANCE.sources.core}" target="_blank" rel="noopener noreferrer">Основной каталог</a> · <a href="${MONK_RULESET_PROVENANCE.sources.expanded}" target="_blank" rel="noopener noreferrer">Дополнение</a>.</p>
        <p>Каталог ${MONK_TECHNIQUES.length} техник. Записи старших уровней доступны для чтения, но не применения.</p>
      </details>
    </section>
    <p class="tx-count" data-technique-count role="status"></p>
    <div class="tx-grid tx-grid--book" data-technique-list>${cardsMarkup}</div>
    <p class="sara-empty-state" data-technique-empty hidden>Нет записей по текущему представлению. Проверьте подготовленные техники или фильтры.</p>
    <p class="technique-card__status" data-technique-editor-status role="status"></p>
    <details class="sara-details"><summary>Дополнительные стили и заговоры</summary>
      <section class="panel-section"><h3>Воинский адепт — стили</h3>
        <div class="technique-list">${WARRIOR_ADEPT_STYLES.map((style) => {
          const presentation = fightingStylePresentation(style);
          return `<article class="technique-card"><h4>${escapeHtml(presentation.title)}</h4><p>${escapeHtml(presentation.prerequisites.join("; ") || "без предварительных требований")}</p><p>${escapeHtml(presentation.text)}</p><details><summary>Оригинал и источник</summary><p>${escapeHtml(style.name)} · Alternate Monk</p></details></article>`;
        }).join("")}</div>
      </section>
      <p class="technique-card__status">Сияние божества: доступные заговоры — ${CLERIC_CANTRIPS.map((spell) => escapeHtml(spellTitle(spell.name))).join(", ")}.</p>
    </details>
    </div>
  `;
  setPanelMarkup(panel, markup, "sara-velaris");
  panel.dataset.techniqueMode = "catalog";
  filterTechniqueCards(panel, view);
  if (draftIsStale) {
    panel.querySelectorAll("[data-technique-draft], [data-signature-slot], [data-technique-choice], [data-technique-commit]")
      .forEach((control) => { control.disabled = true; });
  }
  bindTechniquePanel(panel, "book");
}

function bindTechniquePanel(panel, kind) {
  if (!panel.dataset.viewBound) {
    panel.addEventListener("input", (event) => {
      const field = event.target.closest("[data-technique-view='searchQuery']");
      if (!field || event.isComposing || event.target.isComposing) return;
      const currentContext = getSessionContext();
      const currentView = getTechniqueView(getState(), getSessionKey(currentContext), kind);
      currentView.searchQuery = field.value;
      currentView.mode = kind === "book" ? "catalog" : "mine";
      filterTechniqueCards(panel, currentView);
    });
    panel.addEventListener("compositionend", (event) => {
      const field = event.target.closest("[data-technique-view='searchQuery']");
      if (!field) return;
      const currentView = getTechniqueView(getState(), getSessionKey(getSessionContext()), kind);
      currentView.searchQuery = field.value;
      currentView.mode = kind === "book" ? "catalog" : "mine";
      filterTechniqueCards(panel, currentView);
    });
    panel.addEventListener("change", (event) => {
      const field = event.target.closest("select[data-technique-view]");
      if (!field) return;
      const currentContext = getSessionContext();
      const currentView = getTechniqueView(getState(), getSessionKey(currentContext), kind);
      currentView[field.dataset.techniqueView] = field.value;
      rerenderTechniquePanel(kind, getState());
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
        const view = getTechniqueView(currentState, key, kind);
        const id = target.dataset.techniqueToggle;
        if (view.expandedIds.has(id)) view.expandedIds.delete(id);
        else view.expandedIds.add(id);
        rerenderTechniquePanel(kind, currentState);
        return;
      }
      if (target.matches("[data-technique-target-save]")) {
        getTechniqueView(currentState, key, kind).targetSave = target.dataset.techniqueTargetSave;
        rerenderTechniquePanel(kind, currentState);
        return;
      }
      if (target.matches("[data-technique-filter]")) {
        getTechniqueView(currentState, key, kind).filter = target.dataset.techniqueFilter;
        rerenderTechniquePanel(kind, currentState);
        return;
      }
      if (target.matches("[data-technique-level]")) {
        getTechniqueView(currentState, key, kind).levelFilter = target.dataset.techniqueLevel;
        rerenderTechniquePanel(kind, currentState);
        return;
      }
      if (target.matches("[data-technique-draft]")) {
        if (applyDraftToggle(pendingDrafts.get(key), target.dataset.techniqueDraft,
          target.dataset.desired, currentContext.stateRevision)) {
          rerenderTechniquePanel(kind, currentState);
        }
        return;
      }
      if (target.matches("[data-technique-activation]")) {
        getTechniqueView(currentState, key, kind).activation = target.dataset.techniqueActivation;
        rerenderTechniquePanel(kind, currentState);
        return;
      }
      if (target.matches("[data-technique-edit]")) {
        const available = (currentState.monk?.replacementEntitlements ?? [])
          .filter((item) => eligibleEntitlement(item, currentState));
        const currentView = getTechniqueView(currentState, key, kind);
        const currentEntitlement = available.find((item) => item.id === currentView.entitlementEventId) ?? available[0];
        if (!currentEntitlement) return;
        pendingDrafts.set(key, {
          baseRevision: currentContext.stateRevision,
          draft: createTechniqueDraft(currentState, currentContext, currentEntitlement)
        });
        rerenderTechniquePanel(kind, currentState);
        return;
      }
      if (target.matches("[data-technique-cancel]")) {
        pendingDrafts.delete(key);
        rerenderTechniquePanel(kind, currentState);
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
        rerenderTechniquePanel(kind, currentState);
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
          rerenderTechniquePanel(kind, getState());
          if (!applied.persistence.ok) {
            const freshStatus = panel.querySelector("[data-technique-editor-status]");
            if (freshStatus) freshStatus.textContent = "Выбор применён в памяти, но не сохранён. Повторите сохранение.";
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
