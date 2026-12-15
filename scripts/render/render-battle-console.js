import { escapeHtml } from "./shared/spell-card.js";
import { renderDiePicker } from "./workspace-inputs.js";
import { icon } from "./icons.js";
import { executeBattleCommand } from "../battle/battle-commands.js";
import {
  getActiveWorkspaceSession,
  getWorkspaceRecoverySessions,
  getWorkspaceSessions,
  openNormalAttack,
  openSaraBattleCommand,
  resumeWorkspace,
  requestEndBattle,
  openIncomingAttack,
} from "../workspace/controller.js";
import {
  BATTLE_CATEGORIES,
  getSaraBattleCommandRegistry,
} from "../battle/command-registry.js";
import { getDerivedStats } from "../derived-stats.js";
import { buildRestHitDieCommandId, buildRestReplacementCommandId } from "../workspace/rest-command.js";
import { ABILITY_KEYS, ABILITY_LABELS_RU, SKILL_ID_META } from "../rules/core.js";
import { getSaraRollBreakdown } from "../rolls/providers/sara-roll-breakdown.js";
import { getSaraAttackCount } from "../actions/combat-actions.js";

const hiddenBattleBanners = new Set();

export function hasRecordedOpenSequence(state) {
  const battle = state?.battleConsole?.current;
  return (state?.monk?.combatAssistant?.activeSequences ?? []).some((sequence) =>
    sequence?.status === "open" &&
    Array.isArray(sequence.resolvedAttacks) &&
    sequence.resolvedAttacks.length > 0 &&
    (!battle?.ownTurnId || sequence.ownTurnId === battle.ownTurnId) &&
    Number(sequence.maximumAttacks ?? 0) > sequence.resolvedAttacks.length);
}

export function hideBattleBannerAfterContinue(state) {
  const battleId = state?.battleConsole?.current?.id;
  if (typeof battleId === "string" && battleId) {
    hiddenBattleBanners.add(battleId);
  }
  return Boolean(battleId);
}
import { getState, getSessionContext, updateSessionState } from "../state.js";
import {
  getPlayerHubViewModel,
  getSavedPlayerRecords,
  getOwnTurnContinuationTasks,
} from "../battle/player-hub.js";
import { getSaraInitiativeSnapshot } from "../battle/providers/sara-initiative.js";
import {
  getSaraHudModel,
  renderSaraHud,
  updateSaraHudRegion,
  renderSaraEndBattleButton,
  renderSaraQuickActions,
} from "./sara-hud.js";
import {
  dispatchSceneUi,
  getSceneUiState,
  resetSceneUi,
} from "../battle/scene-ui-state.js";
import { BATTLE_JOURNAL_UI_LIMIT, undoLatestBattleJournalEntry } from "../battle/model.js";

function renderInitiative(battle) {
  const initiative = battle?.initiative;
  if (!initiative) return "";
  const details = initiative.sources.map((source) =>
    `${source.label} ${source.value >= 0 ? "+" : ""}${source.value}`).join(" · ");
  return `<details class="battle-console-initiative">
    <summary>Инициатива: <strong>${initiative.rawD20} + ${escapeHtml(details)} = ${initiative.total}</strong></summary>
  </details>`;
}

function getBattleHudOptions(state) {
  const model = getSaraHudModel(state);
  return {
    showZeroHpBanner: true,
    quickActionsMarkup: renderSaraQuickActions({
      hp: model.hp,
      workspaceOpen: Boolean(getActiveWorkspaceSession()),
    }),
  };
}

function renderBattleCommandCard(entry) {
  const iconPath = entry.navigationGroups.includes("reaction")
    ? '<path d="M13 2 5 13h6l-1 9 9-12h-6l-1-8Z"/>'
    : entry.navigationGroups.includes("bonus")
      ? '<path d="M12 3 14.5 9.5 21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3Z"/>'
      : '<path d="M4 20 17 7m-3-3 6 6M3 21l6-2-5-5-1 7Z"/>';
  if (entry.id === "movement-reference") {
    return `<article class="battle-command-card battle-command-card--reference">
      <header class="battle-command-card__heading">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"
          stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPath}</svg>
        <h3 class="battle-command-card__title">${escapeHtml(entry.titleRu)}</h3>
      </header>
      <div class="battle-command-card__chips">${entry.displayCostTokens
        .map((token) => `<span class="battle-command-card__chip">${escapeHtml(token)}</span>`).join("")}</div>
      <p>${escapeHtml(entry.ruleReference)}</p>
    </article>`;
  }
  return `<article class="battle-command-card ${entry.availability.enabled ? "" : "is-unavailable"}">
    <header class="battle-command-card__heading">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"
        stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPath}</svg>
      <h3 class="battle-command-card__title">${escapeHtml(entry.titleRu)}</h3>
    </header>
    <p>${escapeHtml(entry.displaySummaryRu ?? entry.trigger)}</p>
    <div class="battle-command-card__chips">${entry.displayCostTokens
      .map((token) => `<span class="battle-command-card__chip">${escapeHtml(token)}</span>`).join("")}</div>
    ${entry.availability.reasonRu
      ? `<p class="battle-command-card__reason">${escapeHtml(entry.availability.reasonRu)}</p>` : ""}
    ${entry.ruleReference && entry.ruleReference !== entry.trigger
      ? `<details class="battle-command-card__details"><summary>Подробнее</summary><p>${escapeHtml(entry.ruleReference)}</p></details>` : ""}
    ${entry.navigationGroups.length > 1
      ? `<small>Также: ${escapeHtml(entry.navigationGroups
        .filter((group) => group !== "movement")
        .map((group) => BATTLE_CATEGORIES.find((item) => item.id === group)?.label ?? group)
        .join(", "))}</small>` : ""}
    <button type="button" class="battle-command-card__open"
      data-battle-command-open="${escapeHtml(entry.id)}"
      ${entry.availability.enabled ? "" : "disabled"}>Открыть панель</button>
  </article>`;
}

export function renderHomeActionCard({
  icon: iconName,
  title,
  description,
  actionType,
  cost = "",
  hook,
  disabled = false,
  reason = "",
  warning = "",
  prominent = false,
}) {
  const iconNames = {
    attack: "swords",
    incoming: "shield",
    opportunity: "react",
    roll: "d20",
    ability: "ki",
    inventory: "bag",
    rest: "moon",
    menu: "dots",
  };
  return `<button type="button" class="battle-home-action${prominent ? " battle-home-action--primary primary" : ""}"
    ${hook} ${disabled ? "disabled" : ""}>
    <span class="battle-home-action__icon">${icon(iconNames[iconName] ?? "dots")}</span>
    <span class="battle-home-action__content">
      <strong>${escapeHtml(title)}</strong>
      <span>${escapeHtml(description)}</span>
      ${reason ? `<small class="battle-home-action__reason">${escapeHtml(reason)}</small>` : ""}
      ${warning ? `<small class="battle-home-action__warning">${escapeHtml(warning)}</small>` : ""}
    </span>
    <span class="battle-home-action__meta">${escapeHtml(actionType)}${cost ? `<small>${escapeHtml(cost)}</small>` : ""}</span>
  </button>`;
}

function getCommandActionType(entry) {
  return ({
    action: "Действие",
    "bonus-action": "Бонусное действие",
    reaction: "Реакция",
    movement: "Перемещение",
  })[entry?.activationBudget] ?? "Команда";
}

function getCommandCost(entry) {
  const actionType = getCommandActionType(entry);
  return entry?.displayCostTokens
    ?.filter((token) => token !== actionType)
    .join(" · ") ?? "";
}

function formatCombatSigned(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return "—";
  return numeric >= 0 ? `+${numeric}` : String(numeric);
}

function renderBattleJournal(state) {
  const entries = Array.isArray(state?.battleConsole?.journal)
    ? state.battleConsole.journal.slice(-BATTLE_JOURNAL_UI_LIMIT).reverse()
    : [];
  if (!entries.length) return `<section class="battle-journal" aria-label="Журнал боя">
    <h3>Журнал</h3><p>Пока пусто</p></section>`;
  const latest = entries[0];
  const stateRevision = getSessionContext()?.stateRevision;
  const undoAvailable = latest?.cancellable &&
    latest.snapshot &&
    (latest.snapshot.__stateRevision == null ||
      latest.snapshot.__stateRevision === stateRevision);
  return `<section class="battle-journal" aria-label="Журнал боя">
    <h3>Журнал боя</h3>
    <ol>${entries.map((entry) => `<li>
      <span>${escapeHtml(entry.text)}</span>
      ${entry === latest && undoAvailable
        ? '<button type="button" data-battle-journal-undo>Отменить последнюю запись</button>' : ""}
    </li>`).join("")}</ol>
  </section>`;
}

function renderBattleCommandRow(entry) {
  const enabled = entry.availability.enabled;
  const reason = enabled ? "" : (entry.availability.reasonRu ?? "");
  return `<button type="button" class="battle-command-row" data-battle-command-open="${escapeHtml(entry.id)}"
    ${enabled ? "" : "disabled"}><span class="battle-command-row__icon">${icon(entry?.activationBudget === "reaction" ? "react" : entry?.activationBudget === "bonus-action" ? "ki" : "swords")}</span><span>${escapeHtml(entry.titleRu)}${reason ? `<small>${escapeHtml(reason)}</small>` : ""}</span>
    <em>${escapeHtml(getCommandCost(entry))}</em></button>`;
}

function renderTurnStatus(available) {
  return `<span class="s${available ? "" : " off"}">${available ? "доступно" : "потрачено"}</span>`;
}

function splitByAvailability(entries) {
  const shown = entries.filter((entry) => entry.availability.reasonCode !== "not-selected");
  return {
    enabled: shown.filter((entry) => entry.availability.enabled),
    unavailable: shown.filter((entry) => !entry.availability.enabled),
  };
}

function renderUnavailableRows(entries) {
  return entries.length
    ? `<details class="battle-unavailable"><summary>Недоступные (${entries.length})</summary>
      <div class="rows">${entries.map(renderBattleCommandRow).join("")}</div></details>`
    : "";
}

function pluralAttack(count) {
  return count === 1 ? "удар" : count >= 2 && count <= 4 ? "удара" : "ударов";
}

function renderSaraOwnTurnHome({ commands, view, derived, state }) {
  const normalAttack = commands.find((entry) => entry.id === "normal-attack");
  const rowsFor = (group) => commands.filter((entry) =>
    entry.navigationGroups.includes(group) && entry.activationBudget !== "none" &&
    entry.id !== "normal-attack" && entry.id !== "movement-reference");
  const actionRows = splitByAvailability(rowsFor("action"));
  const bonusRows = splitByAvailability(rowsFor("bonus"));
  const continuationCards = (view.continuations ?? []).map((task) => {
    const sequence = (state.monk?.combatAssistant?.activeSequences ?? []).find((entry) =>
      entry.id === task.sequenceId);
    const maximum = Number(sequence?.maximumAttacks ?? 0);
    const used = Array.isArray(sequence?.resolvedAttacks) ? sequence.resolvedAttacks.length : 0;
    const title = task.kind === "flurry" ? "Шквал ударов"
      : task.kind === "attack-action" ? "Атака"
        : task.kind === "bonus-unarmed" ? "Бонусный удар"
          : task.kind === "returned-projectile" ? "Возвращённый снаряд"
            : "Ответный удар";
    return `<article class="battle-continue-series" data-battle-resume-sequence="${escapeHtml(task.sequenceId)}">
      <strong>Продолжить: ${escapeHtml(title)}</strong>
      <small>удар ${used + 1} из ${maximum}</small>
      <button type="button" data-battle-resume-sequence="${escapeHtml(task.sequenceId)}">Продолжить</button>
    </article>`;
  }).join("");
  return `
    <h2>Действие ${renderTurnStatus(view.budget?.actionAvailable !== false)}</h2>
    <div class="rows battle-quick-rolls">
      ${renderHomeActionCard({
        icon: "attack",
        title: "Атаковать",
        description: `${getSaraAttackCount(state)} ${pluralAttack(getSaraAttackCount(state))} · безоружная атака`,
        actionType: getCommandActionType(normalAttack),
        cost: getCommandCost(normalAttack),
        hook: 'data-battle-command-open="normal-attack"',
        disabled: !normalAttack?.availability.enabled,
        reason: normalAttack?.availability.reasonRu ?? "",
        warning: derived.currentHitPoints === 0 ? "0 ХП" : "",
        prominent: true,
      })}
      ${actionRows.enabled.map(renderBattleCommandRow).join("")}
    </div>
    ${renderUnavailableRows(actionRows.unavailable)}
    <h2>Бонусное ${renderTurnStatus(view.budget?.bonusActionAvailable !== false)}</h2>
    <div class="rows">${bonusRows.enabled.map(renderBattleCommandRow).join("")}</div>
    ${renderUnavailableRows(bonusRows.unavailable)}
    <h2>Движение</h2>
    <h2>Реакции</h2>
    <div class="rows"></div>
    ${continuationCards ? `<section class="battle-continue-series-list" aria-label="Продолжение серии">${continuationCards}</section>` : ""}
    <div class="rows battle-quick-rolls battle-own-turn-links">
      ${renderHomeActionCard({ icon: "incoming", title: "По мне атакуют", description: "КД · отражение · спасбросок", actionType: "разбор", hook: 'data-battle-menu="incoming"' })}
      ${renderHomeActionCard({ icon: "roll", title: "Проверка или спасбросок", description: "без траты", actionType: "открыть", hook: 'data-battle-roll-shortcut="all" data-battle-roll-entry="quick"' })}
    </div>`;
}

function renderSavedRecords(records, owner, continuationIds) {
  const ownerAttrs = owner
    ? `data-record-character="${escapeHtml(owner.characterId)}"
      data-record-generation="${escapeHtml(owner.sessionGeneration)}"`
    : "";
  const canOpen = Boolean(owner);
  const items = [];
  for (const sequence of records.sequences) {
    const attacks = sequence.attacks.map((attack) => {
      const hitLabel = attack.hitResult === "miss" ? "промах"
        : attack.damageStatus === "not-applicable" ? "урон не применяется"
          : attack.hitResult === "hit" ? "попадание" : attack.hitResult ?? "исход не записан";
      const damageLabel = attack.damageStatus === "recorded"
        ? `урон ${escapeHtml(attack.recordedDamage ?? "—")}`
        : attack.damageStatus === "recorded-outside-app" ? "урон учтён вне приложения"
          : attack.damageStatus === "awaiting-damage" ? "ожидается запись урона" : "";
      const seeking = attack.seeking.map((entry) => {
        const result = entry.result
          ? ` · сумма ${escapeHtml(entry.result.attackTotal ?? "—")} · ${escapeHtml(entry.result.hitResult ?? "—")}${entry.result.critical ? " · критический" : ""}`
          : "";
        const control = canOpen && entry.status === "awaiting-replacement"
          ? `<button type="button" ${ownerAttrs} data-saved-seeking-sequence="${escapeHtml(sequence.sequenceId)}"
              data-saved-seeking-attack="${escapeHtml(attack.attackId)}"
              data-saved-seeking-amendment="${escapeHtml(entry.amendmentId)}">Записать оплаченный результат</button>` : "";
        return `<p>Seeking · ${escapeHtml(entry.amendmentId)} ·
          ${entry.status === "awaiting-replacement" ? "ожидается замена" : "результат записан"}
          ${entry.kiPaid === 1 ? "· 1 ци уплачена" : ""}${result}</p>${control}`;
      }).join("");
      const damageAction = canOpen && attack.damageStatus === "awaiting-damage"
        ? `<button type="button" ${ownerAttrs} data-saved-damage-sequence="${escapeHtml(sequence.sequenceId)}"
          data-saved-damage-attack="${escapeHtml(attack.attackId)}">Записать урон</button>` : "";
      return `<li><p>Удар ${escapeHtml(attack.slotNumber ?? "—")}: ${escapeHtml(hitLabel)}${damageLabel ? ` · ${damageLabel}` : ""}</p>
        ${attack.seekingConflict ? `<p role="alert">История Seeking противоречива; изменение недоступно.</p>` : seeking}
        ${attack.seekingConflict ? "" : damageAction}</li>`;
    }).join("");
    const replacements = sequence.replacementResults.map((entry) =>
      `<li>Gentling · слот ${escapeHtml(entry.slotNumber ?? "—")} · сумма ${escapeHtml(entry.sum ?? "—")} ·
        цель ${escapeHtml(entry.targetHp ?? "—")} · ${entry.thresholdMet ? "порог достигнут" : "порог не достигнут"} ·
        ${escapeHtml(entry.cost ?? "—")} ци · ${escapeHtml(entry.dice ?? "—")}к${escapeHtml(entry.sides ?? "—")}</li>`).join("");
    const canContinue = canOpen && continuationIds.has(sequence.sequenceId);
    items.push(`<article class="saved-record" data-record-sequence-id="${escapeHtml(sequence.sequenceId)}"><strong>${escapeHtml(sequence.kind)} · ${escapeHtml(sequence.status)} ·
      использовано ${escapeHtml(sequence.usedSlots)}/${escapeHtml(sequence.maximumAttacks)}</strong>
      ${attacks ? `<ul>${attacks}</ul>` : "<p>Атак нет.</p>"}${replacements ? `<ul>${replacements}</ul>` : ""}
      ${canContinue ? `<button type="button" ${ownerAttrs}
        data-saved-sequence="${escapeHtml(sequence.sequenceId)}">Продолжить последовательность</button>` : ""}</article>`);
  }
  for (const application of records.applications) {
    items.push(`<article class="saved-record"><strong>Применённая техника · ${escapeHtml(application.techniqueId ?? "—")}</strong>
      <p>СЛ ${escapeHtml(application.dc ?? "—")} · исход цели ${escapeHtml(application.targetOutcome ?? "unknown")}</p>
      ${canOpen && !["success", "failure"].includes(application.targetOutcome)
        ? `<button type="button" ${ownerAttrs} data-saved-application="${escapeHtml(application.applicationId)}">Открыть исход цели</button>` : ""}</article>`);
  }
  for (const roll of records.rolls) {
    items.push(`<article class="saved-record"><strong>${escapeHtml(roll.label ?? roll.kind ?? "Бросок")}</strong>
      <p>${escapeHtml(roll.total ?? roll.outcome ?? "Результат сохранён")}
        ${roll.consequencePending ? "· последствие не записано" : ""}</p>
      ${canOpen && roll.consequencePending ? `<button type="button" ${ownerAttrs} data-saved-roll="${escapeHtml(roll.rollId)}">Открыть запись</button>` : ""}</article>`);
  }
  return `<section class="battle-saved-records" aria-label="Сохранённые записи"><h3>Сохранённые записи</h3>
    ${records.sequences.length || records.applications.length || records.rolls.length
      ? items.join("") : "<p>Сохранённых записей нет.</p>"}
    <button type="button" data-battle-menu="tools">Назад к инструментам</button></section>`;
}

function buildBattleConsole(state, uiState = { panel: "home", initiativeDraft: { rawD20: "", battleId: null }, error: "" }) {
  let endBattleOwner = null;
  try {
    const identity = JSON.parse(uiState.ownerKey ?? "");
    if (Array.isArray(identity) && identity.length === 2) {
      endBattleOwner = { characterId: identity[0], sessionGeneration: identity[1] };
    }
  } catch {}
  const activeWorkspace = getActiveWorkspaceSession() ??
    null;
  const view = getPlayerHubViewModel(state);
  const battleId = view.battle?.id ?? null;
  const bannerApplicable = Boolean(endBattleOwner) &&
    ["waiting", "own-turn", "paused"].includes(view.phase);
  const bannerVisible = bannerApplicable && Boolean(battleId) &&
    !hiddenBattleBanners.has(battleId);
  const endBattleButton = !bannerVisible
    ? renderSaraEndBattleButton(state, endBattleOwner)
    : "";
  const derived = getDerivedStats(state);
  const commands = getSaraBattleCommandRegistry(state);
  const initiativeSnapshot = getSaraInitiativeSnapshot(state);
  const saraHudModel = getSaraHudModel(state, derived);
  const saraHudResources = renderSaraHud(saraHudModel, { section: "resources", ...getBattleHudOptions(state) });
  const saraHudStatus = renderSaraHud(saraHudModel, { section: "status", ...getBattleHudOptions(state) });
  const savedRecords = getSavedPlayerRecords(state);
  let savedRecordsOwner = null;
  try {
    const parsedOwner = JSON.parse(uiState.ownerKey ?? "");
    if (Array.isArray(parsedOwner) && parsedOwner.length === 2 &&
        typeof parsedOwner[0] === "string" && Number.isInteger(parsedOwner[1])) {
      savedRecordsOwner = {
        characterId: parsedOwner[0],
        sessionGeneration: parsedOwner[1],
      };
    }
  } catch {}
  const savedRecordsPanel = uiState.panel === "saved-records"
    ? renderSavedRecords(savedRecords, savedRecordsOwner,
      new Set(view.continuations.map((entry) => entry.sequenceId))) : "";
  const phaseLabels = {
    outside: "Исследование",
    waiting: "Бой · Ожидание своего хода",
    "own-turn": `Бой · Мой ход №${view.battle?.ownTurnNumber ?? "—"}`,
    paused: "Сцена приостановлена",
  };
  const budget = view.phase === "own-turn" && view.budget ? `<section class="combat-budget" aria-label="Бюджет хода">
    ${[
      ["action", "Действие", view.budget.actionAvailable],
      ["bonus", "Бонусное", view.budget.bonusActionAvailable],
      ["reaction", "Реакция", view.budget.reactionAvailable],
    ].map(([kind, label, available]) =>
      `<span class="combat-budget__item combat-budget__item--${kind} ${available ? "is-available" : "is-spent"}"
        aria-label="${label}: ${available ? "доступно" : "потрачено"}">${label}</span>`).join("")}
  </section>` : "";

  let phaseBody = "";
  let primaryFooter = "";
  const selectedCategory = uiState.panel;
  const menuGroups = {
    action: "action",
    bonus: "bonus",
  };
  const selectedGroup = menuGroups[selectedCategory];
  const menuEntries = view.phase === "own-turn" && selectedGroup
      ? commands.filter((entry) => entry.navigationGroups.includes(selectedGroup) &&
        entry.activationBudget !== "none")
      : [];
  const navigation = "";
  const savedRest = state.monk?.functionalRuntime?.rest;
  const restResumeId = savedRest?.kind === "short" && savedRest.phase === "hit-dice"
    ? buildRestHitDieCommandId(savedRest.id)
    : savedRest?.kind === "long" && ["replacement-offer", "replacement-edit"].includes(savedRest.phase)
      ? buildRestReplacementCommandId(savedRest.phase === "replacement-edit" ? "edit" : "offer", savedRest.id)
      : null;
  let sceneMenuItems = [];
  if (state.profile?.id === "sara-velaris") {
    if (view.phase === "outside") {
      if (restResumeId) sceneMenuItems.push(`<button type="button" data-battle-scene-action="tools">Дополнительные инструменты</button>`);
    } else {
      sceneMenuItems = [
        `<button type="button" data-battle-scene-action="correct-initiative">Исправить инициативу</button>`,
        ...(restResumeId ? [`<button type="button" data-battle-scene-action="tools">Дополнительные инструменты</button>`] : []),
      ];
    }
  } else {
    sceneMenuItems = [
      ...(view.phase !== "outside" ? [`<button type="button" data-battle-scene-action="correct-initiative">Исправить инициативу</button>`] : []),
      ...(view.phase === "outside" ? [] : [`<button type="button" data-battle-scene-action="initiative-info">Инициатива</button>`]),
      `<button type="button" data-battle-scene-action="tools">Дополнительные инструменты</button>`,
    ];
  }
  const sceneMenu = sceneMenuItems.length ? `<details class="battle-scene-menu">
    <summary aria-label="Меню сцены"></summary>
    <div class="battle-scene-menu__panel">${sceneMenuItems.join("")}</div>
  </details>` : "";
  const initiativeSources = uiState.panel === "initiative-correct"
    ? view.battle?.initiative?.sources ?? []
    : initiativeSnapshot.ok ? initiativeSnapshot.sources : [];
  const initiativeModifier = initiativeSources.reduce((total, source) => total + source.value, 0);
  const initiativeRaw = uiState.initiativeDraft?.rawD20 ?? "";
  const initiativePreview = /^\d+$/.test(initiativeRaw) &&
    Number(initiativeRaw) >= 1 && Number(initiativeRaw) <= 20
    ? String(Number(initiativeRaw) + initiativeModifier) : "—";
  const initiativeForm = (mode) => `<form class="battle-console-init-form"
    data-battle-form="${mode === "start" ? "start" : "correct-initiative"}"
    data-owner="${escapeHtml(uiState.ownerKey ?? "")}" data-scene="${escapeHtml(uiState.sceneKey ?? "")}"
    data-battle-id="${escapeHtml(view.battle?.id ?? "")}">
    <header><strong>${mode === "start" ? "Начало боя" : "Исправление инициативы"}</strong></header>
    <div class="battle-console-init-fields">
      ${renderDiePicker({ name:"rawD20", label:"Физический к20 инициативы", sides:20, value:uiState.initiativeDraft?.rawD20 ?? "",
        inputAttributes:`data-initiative-entry data-modifier="${initiativeModifier}"` })}
    </div>
    <div class="battle-console-init-actions"><output data-initiative-total aria-live="polite">${initiativePreview}</output>
    ${uiState.error ? `<p role="alert">${escapeHtml(uiState.error)}</p>` : ""}
    <button type="submit" class="primary">${mode === "start" ? "В бой" : "Сохранить"}</button>
    <button type="button" data-battle-menu="home">Отмена</button></div></form>`;
  const toolsPanel = uiState.panel === "tools" ? `<section class="battle-secondary-tools">
    <header><strong>Дополнительные инструменты</strong><button type="button" class="battle-secondary-tools__close" data-battle-menu="home" aria-label="Закрыть">${icon("close")}</button></header>
    ${view.phase !== "outside" && state.profile?.id !== "sara-velaris" ? `<button type="button" class="battle-home-action battle-secondary-tools__row" data-battle-scene-action="initiative-info"><span class="battle-home-action__icon">${icon("d20")}</span><span class="battle-home-action__content"><strong>Инициатива</strong></span></button>` : ""}
    ${restResumeId ? `<button type="button" class="battle-home-action battle-secondary-tools__row" data-battle-command-open="${escapeHtml(restResumeId)}"><span class="battle-home-action__icon">${icon("moon")}</span><span class="battle-home-action__content"><strong>Продолжить восстановление</strong></span></button>` : ""}
    ${state.profile?.id === "sara-velaris" ? "" : `<button type="button" class="battle-home-action battle-secondary-tools__row" data-battle-scene-action="saved-records"><span class="battle-home-action__icon">${icon("save")}</span><span class="battle-home-action__content"><strong>Сохранённые записи</strong></span></button>`}
  </section>` : "";
  if (view.phase === "outside") {
    const skillValues = derived?.skillValues ?? derived?.skills ?? derived?.skillMap ?? derived?.derivedSkills ?? {};
    const quickSkills = [
      ["perception", "Восприятие"],
      ["insight", "Проницательность"],
      ["stealth", "Скрытность"],
      ["acrobatics", "Акробатика"],
      ["athletics", "Атлетика"],
      ["deception", "Обман"],
    ];
    const outsideAbilities = commands.filter((entry) =>
      entry.id.startsWith("racial-spell:"));
    const outsideMystic = commands.filter((entry) =>
      entry.id === "mystic-regeneration");
    const abilityRows = (entries) => entries.map((entry) =>
      `<button type="button" class="battle-command-row" data-battle-command-open="${escapeHtml(entry.id)}"
        ${entry.availability.enabled ? "" : "disabled"}><span class="battle-command-row__icon">${icon("ki")}</span>
        <span>${escapeHtml(entry.titleRu)}${entry.availability.enabled ? "" : `<small>${escapeHtml(entry.availability.reasonRu ?? "")}</small>`}</span></button>`).join("");
    const abilityShown = splitByAvailability([...outsideMystic, ...outsideAbilities]);
    const rollTiles = (tab, ids) => ids.map(([id, label]) => {
      const breakdown = getSaraRollBreakdown(state, tab, id);
      const modifier = breakdown.ok ? breakdown.totalModifier : 0;
      return `<button type="button" class="outside-skill-chip"
        data-battle-roll-shortcut="${tab === "saving-throw" ? "saving-throw" : "ability-check"}"
        data-battle-roll-entry="quick" data-roll-id="${escapeHtml(id)}"
        aria-label="${escapeHtml(label)} ${formatCombatSigned(modifier)}">
        <span>${escapeHtml(label)}</span><strong>${escapeHtml(formatCombatSigned(modifier))}</strong></button>`;
    }).join("");
    const skillTiles = rollTiles("ability-check", Object.entries(SKILL_ID_META).map(([id, meta]) => [id, meta.label]));
    const abilityTiles = rollTiles("ability-check", ABILITY_KEYS.map((id) => [id, ABILITY_LABELS_RU[id]]));
    const savingTiles = rollTiles("saving-throw", ABILITY_KEYS.map((id) => [id, ABILITY_LABELS_RU[id]]));
    const home = `<h2>Вне боя</h2>
    <h3 class="outside-quick-rolls__title">Быстрые проверки</h3>
    <section class="outside-quick-rolls" aria-label="Быстрые броски">
      <div class="outside-quick-tabs" role="tablist" aria-label="Тип быстрой проверки">
        <button type="button" role="tab" aria-selected="true" data-quick-check-tab="skills">Навыки</button>
        <button type="button" role="tab" aria-selected="false" data-quick-check-tab="abilities">Характеристики</button>
        <button type="button" role="tab" aria-selected="false" data-quick-check-tab="saves">Спасброски</button>
      </div>
      <div class="outside-quick-rolls__strip" data-quick-check-panel="skills">${skillTiles}</div>
      <div class="outside-quick-rolls__strip" data-quick-check-panel="abilities" hidden>${abilityTiles}</div>
      <div class="outside-quick-rolls__strip" data-quick-check-panel="saves" hidden>${savingTiles}</div>
      <button type="button" class="outside-skill-chip outside-skill-chip--other"
        data-battle-roll-shortcut="all" data-battle-roll-entry="quick"><span>Другой бросок</span></button>
    </section>
    <section class="outside-abilities" aria-label="Способности">
      <h3>Способности</h3>
      <div class="battle-command-grid">${abilityShown.enabled.length ? abilityRows(abilityShown.enabled) : "<p>Нет доступных способностей.</p>"}</div>
      ${abilityShown.unavailable.length ? `<details class="battle-unavailable"><summary>Недоступные (${abilityShown.unavailable.length})</summary>
        <div class="battle-command-grid">${abilityRows(abilityShown.unavailable)}</div></details>` : ""}
    </section>
    ${restResumeId ? `<div class="outside-secondary-actions">
      <button type="button" class="battle-home-action" data-battle-command-open="${escapeHtml(restResumeId)}"><span class="battle-home-action__icon">${icon("moon")}</span><span class="battle-home-action__content"><strong>Продолжить восстановление</strong></span></button>
    </div>` : ""}`;
    phaseBody = `${uiState.panel === "tools" ? toolsPanel : uiState.panel === "initiative-start" ? initiativeForm("start")
      : uiState.panel === "home" ? home : ""}
      ${savedRecordsPanel}`;
    primaryFooter = uiState.panel === "home" ? `<button type="button" class="primary"
      data-battle-scene-action="initiative">Начать бой</button>` : "";
    if (state.profile?.id !== "sara-velaris") {
      const outsideAbilities = commands.filter((entry) =>
        entry.id.startsWith("racial-spell:") || entry.id === "mystic-regeneration");
      const legacyAbilities = `<section><div class="battle-command-grid">${outsideAbilities.map(renderBattleCommandRow).join("")}</div>
        <button type="button" data-battle-menu="home">Назад</button></section>`;
      const legacyHome = `<h2>Вне боя</h2>
      <div class="rows battle-quick-rolls">
        ${renderHomeActionCard({ icon: "roll", title: "Бросок", description: "спасбросок · проверка · навык", actionType: "открыть", hook: 'data-battle-roll-shortcut="all" data-battle-roll-entry="quick"' })}
        ${renderHomeActionCard({ icon: "ability", title: "Способности", description: "Перейти к доступным способностям", actionType: "Открыть меню", hook: 'data-battle-menu="abilities"' })}
        ${renderHomeActionCard({ icon: "rest", title: "Отдых", description: "записать завершённый отдых", actionType: "открыть", hook: 'data-battle-command-open="completed-rest"' })}
      </div>`;
      phaseBody = `${uiState.panel === "tools" ? toolsPanel : uiState.panel === "initiative-start" ? initiativeForm("start")
        : uiState.panel === "abilities" ? legacyAbilities : uiState.panel === "home" ? legacyHome : ""}
        ${savedRecordsPanel}`;
      primaryFooter = uiState.panel === "home" ? `<button type="button" class="primary"
        data-battle-scene-action="initiative">Начать бой</button>` : "";
    }
  } else if (view.phase === "waiting") {
    const opportunityAttack = commands.find((entry) => entry.id === "opportunity-unarmed");
    const model = saraHudModel;
    phaseBody = `${uiState.panel === "tools" ? toolsPanel : uiState.panel === "initiative-correct" ? initiativeForm("correct") : `<h2>Пока не мой ход <span class="s${model.reactionAvailable ? "" : " off"}">${model.reactionAvailable ? "реакция готова" : "реакция потрачена"}</span></h2>
      <div class="rows battle-quick-rolls">
      ${renderHomeActionCard({ icon: "incoming", title: "По мне атакуют", description: "КД · отражение · спасбросок", actionType: "разбор", hook: 'data-battle-menu="incoming"' })}
      ${renderHomeActionCard({ icon: "roll", title: "Бросок", description: "спасбросок · проверка · навык", actionType: "открыть", hook: 'data-battle-roll-shortcut="all" data-battle-roll-entry="quick"' })}
      ${renderHomeActionCard({
        icon: "opportunity",
        title: "Провоцированная атака",
        description: opportunityAttack?.displaySummaryRu ?? opportunityAttack?.trigger ?? "Открыть форму реакции.",
        actionType: "реакция",
        cost: getCommandCost(opportunityAttack),
        hook: 'data-battle-command-open="opportunity-unarmed"',
        disabled: !opportunityAttack?.availability.enabled,
        reason: opportunityAttack?.availability.reasonRu ?? "",
      })}      </div>
      ${savedRecordsPanel}`}`;
    primaryFooter = uiState.panel === "initiative-correct" ? "" : `<button type="button" class="primary"
      data-battle-command="begin-own-turn">Мой ход</button>`;
  } else if (view.phase === "own-turn") {
    const panel = uiState.panel === "action" || uiState.panel === "bonus" ? `<section class="battle-menu-panel">
      <div class="battle-command-grid">${menuEntries.map(renderBattleCommandCard).join("") ||
        "<p>Нет доступных команд в этой категории.</p>"}</div>
      <button type="button" data-battle-menu="home">Назад к ходу</button></section>` : "";
    const endTurnSequence = hasRecordedOpenSequence(state)
      ? (state.monk?.combatAssistant?.activeSequences ?? []).find((sequence) =>
        sequence?.status === "open" &&
        Array.isArray(sequence.resolvedAttacks) &&
        sequence.resolvedAttacks.length > 0 &&
        (!view.battle?.ownTurnId || sequence.ownTurnId === view.battle.ownTurnId))
      : null;
    const endTurnConfirm = uiState.panel === "end-turn-confirm" && endTurnSequence ? `<section class="battle-end-turn-confirm" role="dialog" aria-modal="true" aria-labelledby="end-turn-confirm-title">
      <h2 id="end-turn-confirm-title">Закончить ход?</h2>
      <p>Серия не завершена: удар ${endTurnSequence.resolvedAttacks.length} из ${endTurnSequence.maximumAttacks}. Оставшиеся удары будут потеряны.</p>
      <div class="battle-end-turn-confirm__actions">
        <button type="button" class="secondary" data-battle-end-turn-confirm="cancel">Вернуться</button>
        <button type="button" class="primary" data-battle-end-turn-confirm="confirm">Потерять и закончить</button>
      </div>
    </section>` : "";
    const home = renderSaraOwnTurnHome({ commands, view, derived, state });
    phaseBody = `${uiState.panel === "tools" ? toolsPanel : uiState.panel === "initiative-correct" ? initiativeForm("correct")
      : uiState.panel === "end-turn-confirm" && endTurnSequence ? endTurnConfirm : uiState.panel === "end-turn-confirm" ? home : uiState.panel === "home" ? home : panel}
      ${savedRecordsPanel}`;
    primaryFooter = ["initiative-correct", "end-turn-confirm"].includes(uiState.panel) ? "" : `<button type="button" class="primary"
      data-battle-command="end-own-turn">Закончить ход</button>`;
  } else {
    const resumable = ["waiting", "own-turn"].includes(view.battle?.phaseBeforePause);
    phaseBody = `${uiState.panel === "initiative-correct" ? initiativeForm("correct") : `<section class="battle-player-home">
      <p>${resumable
        ? "Текущий контекст сохранён. Продолжение не восстанавливает ресурсы и не создаёт новый ход."
        : "Контекст приостановленной сцены повреждён. Продолжить её безопасно нельзя."}</p>
      <div class="battle-secondary-tools">
        ${renderInitiative(view.battle)}
      </div>
    </section>`}    ${toolsPanel}${savedRecordsPanel}`;
    primaryFooter = uiState.panel === "initiative-correct" ? "" : `${resumable ? `<button type="button" class="primary"
      data-battle-command="resume-battle">Продолжить прежний ход</button>` : ""}
      `;
  }

  phaseBody = `${phaseBody}${renderBattleJournal(state)}`;
  const recoveries = getWorkspaceRecoverySessions()
    .filter((entry) => !(entry.workspaceSessionId === activeWorkspace?.workspaceSessionId &&
      (activeWorkspace.appliedUnsaved || activeWorkspace.verificationRequired)));
  const recoveryPanel = recoveries.length ? `<section data-sara-workspace-recovery
      aria-label="Техническое восстановление">${recoveries.map((entry) => `<article class="combat-save-recovery__item alert" role="alert">
      <strong>${entry.recoveryKind === "verification" ? "Не удалось подтвердить результат" : "Результат применён, но не сохранён"}</strong>
      <p>${entry.recoveryKind === "verification" ? "Повторное применение заблокировано." : "Повторное применение не требуется."}</p>
      <button type="button" data-workspace-recovery="${escapeHtml(entry.workspaceSessionId)}">
        ${entry.recoveryKind === "verification" ? "Открыть проверку результата" : "Открыть сохранение"}</button>
    </article>`).join("")}</section>` : "";
  const workspaceHostMarkup = `<div class="combat-workspace-host" data-combat-workspace-root
      role="region" aria-label="Активная рабочая панель" ${activeWorkspace ? "" : "hidden"}>
    <header class="action-workspace__header"><div data-workspace-header></div></header>
    <p class="workspace-live-error" data-workspace-error role="alert" hidden></p>
    <section class="action-workspace__body" data-workspace-body aria-label="Текущий этап"></section>
    <footer class="action-workspace__footer"><div data-workspace-footer></div>
      <p data-workspace-status role="status" aria-live="polite"></p></footer>
  </div>`;
  const mainAction = activeWorkspace ? "" : primaryFooter;
  const battleBanner = bannerVisible
    ? `<div class="battle-phase-banner" role="status">
        <strong>Бой продолжается</strong>
        <small>${view.phase === "own-turn"
          ? `Мой ход №${view.battle?.ownTurnNumber ?? "—"} · ХП ${derived.currentHitPoints}/${derived.maxHitPoints}`
          : `Ожидание своего хода · ХП ${derived.currentHitPoints}/${derived.maxHitPoints}`}</small>
        <div class="battle-phase-banner__actions">
          <button type="button" class="secondary" data-battle-command="continue-battle-banner">Продолжить</button>
          ${renderSaraEndBattleButton(state, endBattleOwner)}
        </div>
      </div>` : "";
  return {
    phase: view.phase,
    activeWorkspace: Boolean(activeWorkspace),
    hud: `<header class="sara-app-head">
      <div class="sara-app-head__title"><h2 id="battleConsoleTitle" tabindex="-1">
        ${escapeHtml(phaseLabels[view.phase])}</h2>${endBattleButton}</div>
    </header>${sceneMenu}${battleBanner}`,
    metrics: saraHudResources,
    status: saraHudStatus,
    budget,
    navigation,
    phaseBody,
    pending: recoveryPanel,
    turnControls: `${mainAction ? `<footer class="combat-primary-footer">${mainAction}</footer>` : ""}
      <p class="battle-console-status" data-battle-status role="status"></p>`,
    workspaceHostMarkup,
  };
}

export function renderBattleConsole(state, uiState = {
  panel: "home",
  initiativeDraft: { rawD20: "", battleId: null },
}) {
  const regions = buildBattleConsole(state, uiState);
  const hasPermanentSaraDock = typeof document !== "undefined" &&
    document.querySelector?.("[data-sara-task-dock]");
  return `<section class="sara-combat-shell combat-turn-card panel-section"
      data-player-scene-phase="${regions.phase}"
      data-battle-render-context="${escapeHtml(battleContextKey(state))}"
    data-battle-owner="${escapeHtml(uiState.ownerKey ?? "")}"
    aria-labelledby="battleConsoleTitle">
    <div data-sara-hud>
      <div data-sara-hud-heading>${regions.hud}</div>
      <div data-sara-home-hud>${regions.metrics}</div>
    </div>
    <div data-sara-budget ${regions.activeWorkspace ? "hidden" : ""}>${regions.budget}</div>
    <div data-sara-navigation ${regions.activeWorkspace ? "hidden" : ""}>${regions.navigation}</div>
    <aside data-sara-combat-status aria-label="Состояние персонажа">${regions.status}</aside>
    <div data-sara-task-region data-combat-task-region
      class="${regions.activeWorkspace ? "combat-active-task" : "combat-home-task"}">
      <div data-sara-idle-content ${regions.activeWorkspace ? "hidden" : ""}>
        <div data-sara-phase-content>${regions.phaseBody}</div>
      </div>
      ${hasPermanentSaraDock ? "" : regions.workspaceHostMarkup}
    </div>
    <div data-sara-pending-work>${regions.pending}</div>
    <div data-sara-turn-controls ${regions.activeWorkspace ? "hidden" : ""}>${regions.turnControls}</div>
  </section>`;
}

export function updateBattleConsole(root, state, { forceUi = false } = {}) {
  const context = getSessionContext();
  const owner = {
    characterId: context.characterId,
    sessionGeneration: context.sessionGeneration,
  };
  const uiState = getSceneUiState(root, owner, battleContextKey(state));
  const shell = root.querySelector(".sara-combat-shell");
  if (!shell) {
    root.innerHTML = renderBattleConsole(state, uiState);
    return;
  }
  shell.dataset.battleOwner = uiState.ownerKey;

  const regions = buildBattleConsole(state, uiState);
  const nextContext = battleContextKey(state);
  const contextChanged = shell.dataset.battleRenderContext !== nextContext;
  if (contextChanged || forceUi && !["initiative-start", "initiative-correct"].includes(uiState.panel)) {
    clearInitiativePresentation(root);
  }
  const phaseRegionSelectors = [
    "[data-sara-hud-heading]",
    "[data-sara-budget]",
    "[data-sara-navigation]",
    "[data-sara-pending-work]",
    "[data-sara-turn-controls]",
    "[data-sara-phase-content]",
  ];
  const activeElement = document.activeElement;
  const focusInPhaseRegion = phaseRegionSelectors.some((selector) =>
    shell.querySelector(selector)?.contains(activeElement));
  if (contextChanged) {
    for (const selector of phaseRegionSelectors) {
      const region = shell.querySelector(selector);
      if (region) deferredBattleRegionMarkup.delete(region);
    }
    if (forceUi) {
      for (const selector of [
        "[data-sara-phase-content]",
        "[data-sara-navigation]",
        "[data-sara-turn-controls]",
      ]) {
        const region = shell.querySelector(selector);
        if (region) deferredBattleRegionMarkup.delete(region);
      }
    }
  }
  const updateRegion = (selector, markup) => {
    const region = shell.querySelector(selector);
    if (!region) return;
    if (region.innerHTML === markup) {
      deferredBattleRegionMarkup.delete(region);
      return;
    }
    const forceable = [
      "[data-sara-phase-content]",
      "[data-sara-navigation]",
      "[data-sara-turn-controls]",
    ].includes(selector);
    if (!contextChanged && !(forceUi && forceable) && region.contains(document.activeElement)) {
      deferredBattleRegionMarkup.set(region, markup);
      return;
    }
    region.innerHTML = markup;
    deferredBattleRegionMarkup.delete(region);
  };
  updateRegion("[data-sara-hud-heading]", regions.hud);
  updateSaraHudRegion(
    shell.querySelector("[data-sara-home-hud]"),
    getSaraHudModel(state),
    { section: "resources", ...getBattleHudOptions(state) },
  );
  updateSaraHudRegion(
    shell.querySelector("[data-sara-combat-status]"),
    getSaraHudModel(state),
    { section: "status", ...getBattleHudOptions(state) },
  );
  updateRegion("[data-sara-budget]", regions.budget);
  const navigation = shell.querySelector("[data-sara-navigation]");
  updateRegion("[data-sara-navigation]", regions.navigation);
  updateRegion("[data-sara-pending-work]", regions.pending);
  updateRegion("[data-sara-turn-controls]", regions.turnControls);
  updateRegion("[data-sara-phase-content]", regions.phaseBody);
  const initiativeInput = shell.querySelector("[data-initiative-entry]:checked");
  const initiativeTotal = shell.querySelector("[data-initiative-total]");
  if (initiativeInput && initiativeTotal) {
    const snapshot = uiState.panel === "initiative-correct"
      ? null : getSaraInitiativeSnapshot(state);
    const sources = uiState.panel === "initiative-correct"
      ? state.battleConsole?.current?.initiative?.sources ?? []
      : snapshot?.sources ?? [];
    const modifier = sources.reduce((total, source) => total + source.value, 0);
    initiativeInput.dataset.modifier = String(modifier);
    const die = Number(initiativeInput.value);
    initiativeTotal.textContent = (snapshot === null || snapshot.ok) &&
      Number.isInteger(die) && die >= 1 && die <= 20
      ? String(die + modifier) : "—";
  }
  for (const selector of [
    "[data-sara-budget]",
    "[data-sara-navigation]",
    "[data-sara-turn-controls]",
  ]) {
    const region = shell.querySelector(selector);
    if (region) region.hidden = regions.activeWorkspace;
  }
  const idle = shell.querySelector("[data-sara-idle-content]");
  const taskRegion = shell.querySelector("[data-sara-task-region]");
  const workspace = shell.querySelector("[data-combat-workspace-root]");
  if (idle) idle.hidden = regions.activeWorkspace;
  if (taskRegion) taskRegion.className = regions.activeWorkspace
    ? "combat-active-task" : "combat-home-task";
  if (workspace) workspace.hidden = !regions.activeWorkspace;
  shell.dataset.playerScenePhase = regions.phase;
  shell.dataset.battleRenderContext = nextContext;
  if (contextChanged && focusInPhaseRegion && activeElement?.isConnected === false) {
    shell.querySelector("#battleConsoleTitle")?.focus({ preventScroll: true });
  }
}

export function battleContextKey(state) {
  const battle = state.battleConsole?.current;
  return JSON.stringify([
    battle?.id ?? null,
    battle?.phase ?? "outside",
    battle?.ownTurnId ?? null,
  ]);
}

const deferredBattleRegionMarkup = new Map();
const navigationCallbacks = new WeakMap();
const initiativePresentationCleanup = new WeakMap();

function clearInitiativePresentation(root) {
  initiativePresentationCleanup.get(root)?.();
  initiativePresentationCleanup.delete(root);
}

export function clearBattleConsolePresentation(root) {
  clearInitiativePresentation(root);
}

function activateInitiativePresentation(root, input) {
  clearInitiativePresentation(root);
  const form = input.closest("form");
  const viewport = globalThis.visualViewport;
  if (!form || !viewport) return;
  form.dataset.initiativePresentation = "true";
  const shell = root.querySelector(".sara-combat-shell");
  if (shell) shell.dataset.initiativePresenting = "true";
  const update = () => {
    const availableHeight = Math.max(280, viewport.height - viewport.offsetTop - 16);
    form.style.maxHeight = `${availableHeight}px`;
    form.style.overflowY = "auto";
  };
  update();
  viewport.addEventListener("resize", update);
  viewport.addEventListener("scroll", update);
  const observer = globalThis.MutationObserver
    ? new globalThis.MutationObserver(() => {
      if (!root.isConnected || !root.contains(form) || form.closest?.("[hidden]")) {
        clearInitiativePresentation(root);
      }
    })
    : null;
  observer?.observe(root, { childList: true, subtree: true });
  if (root.parentElement) {
    observer?.observe(root.parentElement, { childList: true });
    observer?.observe(root.parentElement, { attributes: true, attributeFilter: ["hidden"] });
  }
  initiativePresentationCleanup.set(root, () => {
    observer?.disconnect();
    viewport.removeEventListener("resize", update);
    viewport.removeEventListener("scroll", update);
    form.style?.removeProperty?.("max-height");
    form.style?.removeProperty?.("overflow-y");
    delete form.dataset.initiativePresentation;
    if (shell) delete shell.dataset.initiativePresenting;
    for (const property of ["position", "top", "left", "right", "height", "z-index"]) {
      form.style.removeProperty(property);
    }
  });
}

function flushDeferredBattleRegions(root) {
  for (const [region, markup] of deferredBattleRegionMarkup) {
    if (!root.contains(region)) {
      deferredBattleRegionMarkup.delete(region);
      continue;
    }
    if (region.contains(document.activeElement)) continue;
    region.innerHTML = markup;
    deferredBattleRegionMarkup.delete(region);
  }
}

export function bindBattleConsole(root = document, { onNavigate } = {}) {
  if (typeof onNavigate === "function") navigationCallbacks.set(root, onNavigate);
  const sessionContext = getSessionContext();
  const currentState = getState();
  const shell = root.querySelector(".sara-combat-shell");
  if (shell) {
    shell.dataset.battleOwner = JSON.stringify([
      sessionContext.characterId ?? null,
      sessionContext.sessionGeneration ?? null,
    ]);
    shell.dataset.battleRenderContext = battleContextKey(currentState);
  }
  if (root.dataset.battleConsoleBound === "true") return;
  const context = () => {
    const current = getSessionContext();
    return {
      owner: { characterId: current.characterId, sessionGeneration: current.sessionGeneration },
      sceneKey: battleContextKey(getState()),
    };
  };
  const rerender = (forceUi = false) => {
    updateBattleConsole(root, getState(), { forceUi });
  };
  const changePanel = (panel) => {
    if (!["initiative-start", "initiative-correct"].includes(panel)) {
      clearInitiativePresentation(root);
    }
    const { owner, sceneKey } = context();
    dispatchSceneUi(root, owner, sceneKey, { type: "set-panel", panel });
    rerender(true);
  };
  const reportFailure = (message) => {
    const status = root.querySelector("[data-battle-status]");
    if (status) status.textContent = message;
  };
  const runBattleCommand = (command) => {
    if (command === "end-battle") {
      const state = getState();
      const context = getSessionContext();
      const result = requestEndBattle({
        owner: { characterId: context.characterId, sessionGeneration: context.sessionGeneration },
        battleId: state.battleConsole?.current?.id,
      }, {
        onSettled: (settled) => {
          if (settled.status === "rejected") reportFailure(settled.reason);
          else if (settled.status === "verification-required") {
            reportFailure("Не удалось подтвердить завершение боя. Повторное выполнение не выполнялось.");
          } else if (settled.status === "applied") rerender();
        },
      });
      return result.status === "applied";
    }
    const result = executeBattleCommand(command);
    if (result.status !== "applied") {
      reportFailure(`Действие не выполнено: ${result.reason ?? "ошибка сохранения"}.`);
      return false;
    }
    rerender();
    return true;
  };
  root.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    if (!root.contains(event.target)) return;
    const quickTab = event.target.closest("[data-quick-check-tab]");
    if (quickTab) {
      root.querySelectorAll("[data-quick-check-tab]").forEach((tab) =>
        tab.setAttribute("aria-selected", tab === quickTab ? "true" : "false"));
      root.querySelectorAll("[data-quick-check-panel]").forEach((panel) =>
        panel.hidden = panel.dataset.quickCheckPanel !== quickTab.dataset.quickCheckTab);
      return;
    }
    const endButton = event.target.closest("[data-sara-end-battle]");
    if (endButton && root.contains(endButton)) {
      if (endButton.disabled || endButton.closest("[hidden]")) return;
      let owner;
      try {
        const identity = JSON.parse(endButton.dataset.battleOwner);
        if (!Array.isArray(identity) || identity.length !== 2 ||
            typeof identity[0] !== "string" || !Number.isInteger(identity[1])) throw new Error();
        owner = { characterId: identity[0], sessionGeneration: identity[1] };
      } catch {
        reportFailure("Не удалось проверить владельца кнопки завершения боя.");
        return;
      }
      const result = requestEndBattle(
        { owner, battleId: endButton.dataset.battleId },
        {
          onSettled: (settled) => {
            if (settled.status === "rejected") reportFailure(settled.reason);
            else if (settled.status === "verification-required") {
              reportFailure("Не удалось подтвердить завершение боя. Повторное выполнение не выполнялось.");
            } else if (settled.status === "applied") rerender();
          },
        },
      );
      return;
    }
    const shell = root.querySelector(".sara-combat-shell");
    const liveContext = context();
    const liveOwnerKey = JSON.stringify([
      liveContext.owner.characterId ?? null,
      liveContext.owner.sessionGeneration ?? null,
    ]);
    const savedControl = event.target.closest("[data-saved-damage-sequence], [data-saved-seeking-sequence], [data-saved-application], [data-saved-roll], [data-saved-sequence]");
    if (shell && (shell.dataset.battleOwner !== liveOwnerKey ||
        shell.dataset.battleRenderContext !== liveContext.sceneKey)) {
      const staleRecordControl = savedControl && root.contains(savedControl);
      rerender();
      if (staleRecordControl) {
        reportFailure("Запись устарела после смены сеанса или сцены; выберите её заново.");
      }
      return;
    }
    if (savedControl && root.contains(savedControl)) {
      if (savedControl.disabled) return;
      if (savedControl.dataset.recordCharacter !== String(liveContext.owner.characterId ?? "") ||
          savedControl.dataset.recordGeneration !== String(liveContext.owner.sessionGeneration ?? "")) {
        reportFailure("Эта запись относится к прежнему сеансу персонажа.");
        return;
      }
      const workspace = getActiveWorkspaceSession();
      const workspaceBlocker = [workspace, ...getWorkspaceSessions()].find((entry) =>
        entry && (entry.submitting || entry.appliedUnsaved ||
          entry.verificationRequired || entry.gentlingVerificationRequired ||
          entry.readOnly || entry.dirty));
      if (workspaceBlocker?.submitting) {
        reportFailure("Сначала завершите сохранение текущего результата.");
        return;
      }
      if (workspaceBlocker?.appliedUnsaved) {
        reportFailure("Сначала повторите сохранение применённого результата.");
        return;
      }
      if (workspaceBlocker?.verificationRequired ||
          workspaceBlocker?.gentlingVerificationRequired ||
          workspaceBlocker?.stage === "verification" || workspaceBlocker?.readOnly) {
        reportFailure("Сначала проверьте результат текущего действия.");
        return;
      }
      if (workspaceBlocker?.dirty) {
        reportFailure("Сначала завершите или отмените текущий ввод.");
        return;
      }
      const currentCharacter = getState();
      const records = getSavedPlayerRecords(currentCharacter);
      let result;
      if (savedControl.dataset.savedDamageSequence) {
        const { savedDamageSequence: sequenceId, savedDamageAttack: attackId } = savedControl.dataset;
        const parent = records.sequences.find((entry) => entry.sequenceId === sequenceId);
        if (!parent?.attacks.some((entry) => entry.attackId === attackId && entry.damageStatus === "awaiting-damage")) {
          reportFailure("Выбранный удар больше не ожидает записи урона.");
          return;
        }
        result = openNormalAttack({ sequenceId, attackId, mode: "historical-damage", invoker: savedControl });
      } else if (savedControl.dataset.savedSeekingSequence) {
        const { savedSeekingSequence: sequenceId, savedSeekingAttack: attackId,
          savedSeekingAmendment: amendmentId } = savedControl.dataset;
        const parent = records.sequences.find((entry) => entry.sequenceId === sequenceId);
        const attack = parent?.attacks.find((entry) => entry.attackId === attackId);
        if (!attack || attack.seekingConflict ||
            !attack.seeking.some((entry) => entry.amendmentId === amendmentId && entry.status === "awaiting-replacement")) {
          reportFailure("Выбранная оплаченная запись изменилась или противоречива.");
          return;
        }
        result = openNormalAttack({ sequenceId, attackId, invoker: savedControl });
      } else if (savedControl.dataset.savedApplication) {
        const applicationId = savedControl.dataset.savedApplication;
        const application = records.applications.find((entry) =>
          entry.applicationId === applicationId);
        if (!application || ["success", "failure"].includes(application.targetOutcome)) {
          reportFailure(application ? "Исход цели уже записан." : "Запись исхода цели не найдена.");
          return;
        }
        result = openSaraBattleCommand(`pending-save:${applicationId}`, savedControl);
      } else if (savedControl.dataset.savedRoll) {
        const rollId = savedControl.dataset.savedRoll;
        const roll = records.rolls.find((entry) => entry.rollId === rollId);
        if (!roll || !roll.consequencePending) {
          reportFailure(roll ? "Последствие броска уже завершено." : "Запись броска не найдена.");
          return;
        }
        result = openSaraBattleCommand(`pending-roll:${rollId}`, savedControl);
      } else {
        const sequenceId = savedControl.dataset.savedSequence;
        const currentRemainder = getOwnTurnContinuationTasks(currentCharacter)
          .some((entry) => entry.sequenceId === sequenceId);
        if (!currentRemainder || !records.sequences.some((entry) =>
          entry.sequenceId === sequenceId && entry.status === "open" &&
          !entry.attacks.some((attack) => attack.seekingConflict))) {
          reportFailure("Остаток последовательности больше недоступен в текущем контексте.");
          return;
        }
        result = openNormalAttack({ sequenceId, invoker: savedControl });
      }
      if (!result?.ok) reportFailure(result?.reason ?? "Не удалось открыть выбранную запись.");
      return;
    }
    const directDamageButton = event.target.closest("[data-battle-incoming-direct]");
    if (directDamageButton && root.contains(directDamageButton)) {
      const result = openIncomingAttack(directDamageButton, { mode: "direct-damage" });
      if (!result.ok) reportFailure(result.reason);
      return;
    }
    const menuButton = event.target.closest("[data-battle-menu]");
    if (menuButton && root.contains(menuButton) && !menuButton.disabled) {
      if (menuButton.dataset.battleMenu === "incoming") {
        const result = openIncomingAttack(menuButton);
        if (!result.ok) reportFailure(result.reason);
        return;
      }
      changePanel(menuButton.dataset.battleMenu);
      return;
    }
    const endTurnDecision = event.target.closest("[data-battle-end-turn-confirm]");
    if (endTurnDecision && root.contains(endTurnDecision)) {
      if (endTurnDecision.dataset.battleEndTurnConfirm === "confirm") {
        runBattleCommand("end-own-turn");
      } else {
        changePanel("home");
      }
      return;
    }
    const sceneAction = event.target.closest("[data-battle-scene-action]");
    if (sceneAction && root.contains(sceneAction) && !sceneAction.disabled) {
      const { owner, sceneKey } = context();
      const battle = getState().battleConsole?.current;
      const action = sceneAction.dataset.battleSceneAction;
      if (action === "tools" || action === "initiative-info") {
        dispatchSceneUi(root, owner, sceneKey, { type: "set-panel", panel: "tools" });
      } else if (action === "saved-records") {
        dispatchSceneUi(root, owner, sceneKey, { type: "set-panel", panel: "saved-records" });
      } else if (action === "initiative") {
        dispatchSceneUi(root, owner, sceneKey, {
          type: "open-initiative", mode: "start", rawD20: "", battleId: null,
        });
      } else if (action === "correct-initiative" && battle?.id && battle.initiative) {
        dispatchSceneUi(root, owner, sceneKey, {
          type: "open-initiative", mode: "correct",
          rawD20: String(battle.initiative.rawD20), battleId: battle.id,
        });
      }
      rerender(true);
      return;
    }
    const navigationButton = event.target.closest("[data-battle-navigate]");
    if (navigationButton && root.contains(navigationButton) && !navigationButton.disabled) {
      const tabId = navigationButton.dataset.battleNavigate;
      if (!["inventory", "techniques"].includes(tabId)) {
        reportFailure("Недопустимый раздел навигации.");
        return;
      }
      const navigate = navigationCallbacks.get(root);
      if (!navigate) {
        reportFailure("Навигация недоступна: callback вкладок не подключён.");
        return;
      }
      try {
        navigate(tabId);
      } catch (error) {
        reportFailure(`Не удалось открыть раздел: ${error instanceof Error ? error.message : String(error)}.`);
      }
      return;
    }
    const rollPresetButton = event.target.closest("[data-roll-preset]");
    if (rollPresetButton && root.contains(rollPresetButton) && !rollPresetButton.disabled) {
      const kind = rollPresetButton.dataset.rollPreset;
      const result = openSaraBattleCommand("character-roll", rollPresetButton, {
        rollPreset: { kind, id: "strength" },
      });
      if (!result.ok) reportFailure(result.reason);
      return;
    }
    const journalUndo = event.target.closest("[data-battle-journal-undo]");
    if (journalUndo && root.contains(journalUndo)) {
      updateSessionState(getSessionContext(), (draft) => {
        const context = getSessionContext();
        const result = undoLatestBattleJournalEntry(draft, context?.stateRevision);
        if (!result.ok) {
          reportFailure(result.reason === "stale-revision"
            ? "Отменить эту запись больше нельзя." : result.reason);
          return false;
        }
        return result.restored;
      }, { operationId: `journal-undo-${Date.now()}` });
      rerender(true);
      return;
    }
    if (event.target.closest("[data-battle-end-turn]")) {
      const state = getState();
      const recordedOpenSequence = hasRecordedOpenSequence(state);
      if (!recordedOpenSequence) {
        runBattleCommand("end-own-turn");
        return;
      }
      changePanel("end-turn-confirm");
      return;
    }
    const rollShortcut = event.target.closest("[data-battle-roll-shortcut]");
    if (rollShortcut && root.contains(rollShortcut)) {
      const presetType = rollShortcut.dataset.battleRollShortcut;
      const rollPreset = presetType === "all" ? {}
        : { kind: presetType, id: rollShortcut.dataset.rollId };
      const result = openSaraBattleCommand("character-roll", rollShortcut, {
        rollPreset,
        battleQuickEntry: presetType === "all",
      });
      if (!result.ok) reportFailure(result.reason);
      return;
    }
    const historicalDamage = event.target.closest("[data-battle-open-historical-damage]");
    if (historicalDamage && root.contains(historicalDamage)) {
      const result = openNormalAttack({
        sequenceId: historicalDamage.dataset.battleOpenHistoricalDamage,
        attackId: historicalDamage.dataset.battleAttackId,
        mode: "historical-damage",
        invoker: historicalDamage,
      });
      if (!result.ok) reportFailure(result.reason);
      return;
    }
    const seekingTask = event.target.closest("[data-battle-open-seeking]");
    if (seekingTask && root.contains(seekingTask)) {
      const result = openNormalAttack({
        sequenceId: seekingTask.dataset.battleOpenSeeking,
        attackId: seekingTask.dataset.battleAttackId,
        invoker: seekingTask,
      });
      if (!result.ok) reportFailure(result.reason);
      return;
    }
    const sequenceButton = event.target.closest("[data-battle-resume-sequence]");
    if (sequenceButton && root.contains(sequenceButton)) {
      const result = openNormalAttack({
        sequenceId: sequenceButton.dataset.battleResumeSequence,
        invoker: sequenceButton,
      });
      if (!result.ok) reportFailure(result.reason);
      return;
    }
    const commandButton = event.target.closest("[data-battle-command-open]");
    if (commandButton && root.contains(commandButton) && !commandButton.disabled) {
      const restKind = ["short", "long"].includes(commandButton.dataset.restKind)
        ? commandButton.dataset.restKind
        : undefined;
      const result = openSaraBattleCommand(commandButton.dataset.battleCommandOpen, commandButton,
        restKind ? { restKind } : {});
      if (!result.ok) {
        reportFailure(result.reason);
      }
      return;
    }
    const resumeShortcut = event.target.closest("[data-workspace-recovery]");
    if (resumeShortcut && root.contains(resumeShortcut)) {
      const result = resumeWorkspace(resumeShortcut.dataset.workspaceRecovery);
      if (!result.ok) {
        reportFailure(result.reason);
      }
      return;
    }
    const button = event.target.closest("[data-battle-command]");
    if (button && root.contains(button) && !button.disabled) {
      if (button.dataset.battleCommand === "continue-battle-banner") {
        const state = getState();
        hideBattleBannerAfterContinue(state);
        if (state.battleConsole?.current?.phase === "paused") {
          runBattleCommand("resume-battle");
        } else {
          rerender();
        }
        return;
      }
      if (button.dataset.battleCommand === "end-own-turn") {
        const state = getState();
        const recordedOpenSequence = hasRecordedOpenSequence(state);
        if (!recordedOpenSequence) {
          runBattleCommand("end-own-turn");
          return;
        }
        changePanel("end-turn-confirm");
        return;
      }
      runBattleCommand(button.dataset.battleCommand);
    }
  });
  root.addEventListener("focusout", () => queueMicrotask(() => flushDeferredBattleRegions(root)));
  root.addEventListener("focusin", (event) => {
    const input = event.target?.closest?.("[data-initiative-entry]");
    if (input && root.contains(input)) activateInitiativePresentation(root, input);
  });
  root.addEventListener("focusout", (event) => {
    if (!event.target?.matches?.("[data-initiative-entry]")) return;
    queueMicrotask(() => {
      const active = document.activeElement;
      if (!active?.closest?.("[data-battle-form]")) clearInitiativePresentation(root);
    });
  });
  root.addEventListener("input", (event) => {
    const input = event.target.closest("[data-initiative-entry]");
    if (!input || !root.contains(input)) return;
    const { owner, sceneKey } = context();
    dispatchSceneUi(root, owner, sceneKey, { type: "set-draft", rawD20: input.value });
    const die = Number(input.value);
    const modifier = Number(input.dataset.modifier);
    const total = root.querySelector("[data-initiative-total]");
    if (total) total.textContent = Number.isInteger(die) && die >= 1 && die <= 20 &&
      Number.isFinite(modifier) ? String(die + modifier) : "—";
  });
  root.addEventListener("submit", (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || !root.contains(form) ||
        !["start", "correct-initiative"].includes(form.dataset.battleForm)) return;
    event.preventDefault();
    const command = form.dataset.battleForm === "start"
      ? "start-battle"
      : "correct-initiative";
    const currentContext = context();
    const battle = getState().battleConsole?.current;
    const uiState = getSceneUiState(root, currentContext.owner, currentContext.sceneKey);
    const rawD20 = form.querySelector?.("[data-initiative-entry]:checked")?.value ??
      form.elements?.rawD20?.value ?? "";
    const validDie = /^\d+$/.test(rawD20) && Number(rawD20) >= 1 && Number(rawD20) <= 20;
    const stale = form.dataset.owner !== JSON.stringify([
      currentContext.owner.characterId ?? null,
      currentContext.owner.sessionGeneration ?? null,
    ]) || form.dataset.scene !== currentContext.sceneKey ||
      (command === "correct-initiative" &&
        (form.dataset.battleId !== battle?.id || uiState.initiativeDraft.battleId !== battle?.id));
    if (stale || !validDie) {
      const error = stale
        ? "Форма устарела. Откройте её заново в текущей сцене."
        : "Введите целое число от 1 до 20.";
      dispatchSceneUi(root, currentContext.owner, currentContext.sceneKey, {
        type: "set-error", error,
      });
      rerender(true);
      return;
    }
    const result = executeBattleCommand(command, {
      rawD20,
    });
    const status = root.querySelector("[data-battle-status]");
    if (status && result.status !== "applied") {
      const reason = result.reason ?? "ошибка сохранения";
      dispatchSceneUi(root, currentContext.owner, currentContext.sceneKey, {
        type: "set-error", error: reason,
      });
      status.textContent = `${command === "start-battle" ? "Сцену не удалось начать" : "Инициативу не удалось исправить"}: ${reason}.`;
    } else {
      const updated = getState();
      const updatedContext = getSessionContext();
      const updatedOwner = {
        characterId: updatedContext.characterId,
        sessionGeneration: updatedContext.sessionGeneration,
      };
      dispatchSceneUi(root, updatedOwner, battleContextKey(updated), {
        type: "set-panel", panel: "home",
      });
      rerender(true);
    }
  });
  root.dataset.battleConsoleBound = "true";
}
