import { getWorkspaceAttackContext, getNormalAttackFingerprint } from "./attack-adapter.js";
import { getSaraRollBreakdown } from "../rolls/providers/sara-roll-breakdown.js";
import { SKILL_ID_META } from "../rules/core.js";
import { openWorkspaceHost } from "./host.js";
import { createId } from "./session-store.js";
import { suspendCurrentSession } from "./session-helpers.js";
import { sequenceCurrentForAttack } from "./command-descriptors.js";
import { canOpenNewSequence, findSequenceAndDamage } from "./session-queries.js";
import { resumeWorkspace } from "./dispatch.js";
import { buildRestReplacementCommandId } from "./rest-command.js";
import { getCurrentWorkspaceStrikeParent } from "./attack-adapter.js";
import { renderIncomingCatchControls, renderIncomingReplyDamageControls, renderIncomingReplyHitControls, renderIncomingPreview, renderIncomingSaveFooter } from "../render/render-incoming-workspace.js";
import { focusWorkspaceHeading } from "./host.js";
import { renderCommandWorkspace, renderWorkspaceConsequencePreview, renderWorkspaceRollPreview, renderWorkspacePotionPreview, renderWorkspaceExternalHealingPreview, renderWorkspaceCurrencyPreview, renderWorkspaceHitDiePreview, updateRestReplacementSubchoices } from "../render/render-command-workspace.js";
import { renderAttackWorkspace } from "../render/render-attack-workspace.js";
import { declineSaraRestReplacement, finishSaraShortRest } from "../actions/sara-functional.js";
import { stepKey } from "./session-helpers.js";
import { getSequence } from "./command-descriptors.js";
import { requestEndBattle } from "./end-battle.js";
import { syncSaveCompatibility } from "./incoming-support.js";
import { clearAttackInputFeedback, setStep } from "./view.js";
import { applyStrikeToCurrentHit, operationId, refreshWorkspaceOwnerRevision, requireOwner, setError, submitAttack } from "./attack-submit.js";
import { applyRollAmendment, submitRollConsequence, submitRollFollowup, submitRollOutcome } from "./roll-submit.js";
import { declineMissileReturn, finishCurrentSession, openMissileReturnForm, startDeflectCounter, submitCommand, submitMissileReturn } from "./command-submit.js";
import { beginSeekingStrikeRoute, submitSeekingStrike } from "./seeking.js";
import { markDamageOutside, submitDamage } from "./attack-damage.js";
import { beginGentlingTouchRoute, cancelGentlingDraft, submitGentlingTouch } from "./gentling.js";
import {
  getDerivedStats,
} from "../derived-stats.js";
import {
  requestConfirmation as requestConfirmSheet,
} from "../ui/confirm-sheet.js";
import {
  getWorkspaceAttackSequence,
  isWorkspaceOwnerCurrent,
} from "./attack-adapter.js";
import {
  getUsedAttackSlots,
} from "../actions/combat-actions.js";
import {
  incomingContextIsCurrent,
} from "../battle/incoming-event-draft.js";
import {
  closeWorkspaceHost,
  getWorkspaceHost,
  initWorkspaceHost,
  updateWorkspaceResources,
  updateWorkspaceFooter,
  workspaceHostIsOpen,
} from "./host.js";
import {
  updateWorkspaceGentlingProjection,
  renderWorkspaceAttackPreview,
  renderWorkspaceDamagePreview,
} from "../render/render-attack-workspace.js";
import {
  getSessionContext,
  retryPersistedState,
  getState,
} from "../state.js";
import { session, suspendedSessions, appInstanceId, setSession } from "./session-store.js";
import { getCommandDescriptor, getRelevantFingerprint } from "./command-descriptors.js";
import { disposeWorkspaceOwner } from "./end-battle.js";
import { incomingReceiptEvidence, syncIncomingPreviewFingerprint } from "./incoming-support.js";
import { rehydrateFromState } from "./rehydrate.js";
import { render, restoreParentSession } from "./view.js";
import {
  hasExplicitWorkspaceVerification,
  handleAction,
  handleSubmit,
  openIncomingAttack,
  updateInput,
} from "./dispatch.js";

export function minimizeWorkspace() {
  return false;
}

export function prepareWorkspaceTabTransition(fromTab, toTab) {
  void fromTab;
  void toTab;
}

export function reconcileWorkspaceAfterStateChange(state, metadata = null) {
  if (!session) return;
  if (!isWorkspaceOwnerCurrent(session.owner) || session.owner.appInstanceId !== appInstanceId) {
    disposeWorkspaceOwner(session.owner, "session-changed");
    return;
  }
  if (session.submitting) {
    session.deferredReconcile = true;
    updateWorkspaceResources(state, getDerivedStats(state).maxHitPoints);
    return;
  }
  if (session.workspaceType === "incoming") {
    if (!session.submitting) {
      syncIncomingPreviewFingerprint(session.incomingDraft, state, true);
    }
    if (metadata?.kind === "persistence-retry" && metadata.persistenceResult?.ok &&
        session.appliedUnsaved && session.incomingDraft.pendingOperationId &&
        session.incomingDraft.pendingNormalizedRequest) {
      try {
        const evidence = incomingReceiptEvidence(
          state,
          session.incomingDraft.pendingOperationId,
          session.incomingDraft.pendingNormalizedRequest,
        );
        if (evidence.status === "applied") {
          session.incomingDraft.appliedReceipt = evidence.receipt;
          session.appliedUnsaved = false;
          session.incomingDraft.stage = "result";
          session.status = "Сохранение выполнено.";
        } else {
          session.incomingDraft.stage = "verification";
          session.incomingDraft.error = evidence.reason ??
            "Сохранение выполнено, но применение не подтверждено.";
        }
      } catch (error) {
        session.incomingDraft.stage = "verification";
        session.incomingDraft.error = error instanceof Error ? error.message : String(error);
      }
    } else if (session.incomingDraft.stage !== "verification" &&
        !session.incomingDraft.appliedReceipt &&
        !incomingContextIsCurrent(session.incomingDraft, state, getSessionContext())) {
      session.incomingDraft.stage = "expired";
    }
    if (workspaceHostIsOpen()) render();
    return;
  }
  if (session.workspaceType === "attack") rehydrateFromState(state);
  if (metadata?.kind === "persistence-retry" && metadata.persistenceResult?.ok) {
    session.appliedUnsaved = false;
    session.status = "Сохранение выполнено.";
  }
  if (workspaceHostIsOpen()) {
    const host = getWorkspaceHost();
    const hp = host?.querySelector("[data-workspace-hp]");
    const ki = host?.querySelector("[data-workspace-ki]");
    const derived = getDerivedStats(state);
    if (hp) hp.textContent = `${state.combat?.hp?.current ?? "—"}/${derived.maxHitPoints}`;
    if (ki) ki.textContent = String(state.combat?.ki?.current ?? "—");
  }
  if (session.workspaceType === "command" && session.currentStep === "command-input") {
    session.command = getCommandDescriptor(state, session.scenarioId) ?? session.command;
    if (workspaceHostIsOpen()) render();
    return;
  }
  if (!session.readOnly && session.currentStep === "attack-input") {
    const currentFingerprint = getRelevantFingerprint(
      state, session.sequenceId, session.firstAttempt,
    );
    if (currentFingerprint !== session.relevantPreviewFingerprint) {
      session.confirmationRequired = true;
      session.relevantPreviewFingerprint = currentFingerprint;
      if (workspaceHostIsOpen()) {
        const warning = getWorkspaceHost()?.querySelector(".workspace-warning");
        if (warning) warning.textContent =
          "Профиль или боевой контекст изменился. Проверьте обновлённый расчёт перед записью.";
        renderWorkspaceAttackPreview(session, state);
      }
    } else if (workspaceHostIsOpen()) {
      renderWorkspaceAttackPreview(session, state);
    }
  }
  if (session.currentStep === "damage-input" && workspaceHostIsOpen()) {
    renderWorkspaceDamagePreview(session);
  }
  if (session.currentStep === "gentling-input" && workspaceHostIsOpen()) {
    updateWorkspaceFooter(updateWorkspaceGentlingProjection(session, state));
  }
}

export function hasDirtyWorkspaceDraft(owner = null) {
  return getAllWorkspaceSessions().some((entry) => entry.dirty &&
    (!owner || (owner.characterId === entry.owner.characterId &&
      owner.sessionGeneration === entry.owner.sessionGeneration)));
}

export function hasUnsavedWorkspaceOperation(owner = null) {
  return getAllWorkspaceSessions().some((entry) => entry.appliedUnsaved &&
    (!owner || (owner.characterId === entry.owner.characterId &&
      owner.sessionGeneration === entry.owner.sessionGeneration)));
}

export function hasDirtyWorkspaceInput(owner = null) {
  return hasDirtyWorkspaceDraft(owner);
}

export function prepareWorkspaceCharacterTransition(target, continuation = null, { confirmed = false } = {}) {
  const sessions = getAllWorkspaceSessions();
  if (!sessions.length) return { ok: true };
  if (sessions.some((entry) => entry.appliedUnsaved)) {
    const saved = retryPersistedState();
    if (!saved.ok) return { ok: false, reason: "Изменение применено, но не сохранено. Переключение персонажа отменено." };
    for (const entry of sessions) entry.appliedUnsaved = false;
  }
  if (sessions.some((entry) => entry.dirty) && !confirmed &&
      !requestConfirmSheet("Есть незавершённый ввод. Остаться — Отмена. Закрыть без применения и перейти к другому персонажу?")) {
    return { ok: false, reason: "Переход отменён." };
  }
  if (continuation && session) session.pendingTransition = { target, continuation };
  return { ok: true };
}

export function isWorkspaceOpen() {
  return workspaceHostIsOpen();
}

function getWorkspaceSessionLabel(entry) {
  if (entry.appliedUnsaved) return "Сохранить применённый результат";
  if (entry.readOnly) return "Устаревшая рабочая панель · только просмотр";
  if (entry.workspaceType === "command" && entry.scenarioId === "character-roll" &&
      entry.currentStep === "roll-pick") {
    return "Выбрать бросок";
  }
  if (entry.currentStep === "attack-input" && entry.sequenceId) {
    const sequence = getWorkspaceAttackSequence(getState(), entry.sequenceId);
    if (sequence) {
      const next = getUsedAttackSlots(sequence) + 1;
      return `Продолжить атаку · удар ${next} из ${sequence.maximumAttacks}`;
    }
  }
  return entry.workspaceType === "command" && entry.currentStep === "roll-result"
      ? entry.rollRecord?.consequence?.status === "awaiting-outcome"
        ? "Указать исход броска" : "Продолжить последствие броска"
      : entry.currentStep === "damage-input" ? "Продолжить запись урона"
      : entry.currentStep === "attack-input" ? "Продолжить действие «Атака»"
        : "Продолжить рабочую панель атаки";
}

function getAllWorkspaceSessions() {
  return [...new Set([...(session ? [session] : []), ...suspendedSessions])];
}

function isUnrecordedWorkspaceDraft(entry) {
  if (entry.workspaceType === "incoming" || entry.submitting ||
      entry.appliedUnsaved || hasExplicitWorkspaceVerification(entry)) return false;
  if (entry.workspaceType === "command" && entry.scenarioId === "character-roll" &&
      entry.currentStep === "roll-pick") return false;
  return entry.dirty === true && !entry.appliedUnsaved && !entry.submitting &&
    ["attack-input", "damage-input", "command-input", "strike-input",
      "seeking-input", "gentling-input"].includes(entry.currentStep);
}

export function discardWorkspaceDraft(workspaceSessionId) {
  const entry = getAllWorkspaceSessions().find((candidate) =>
    candidate.workspaceSessionId === workspaceSessionId);
  if (!entry || !isWorkspaceOwnerCurrent(entry.owner) ||
      entry.owner.appInstanceId !== appInstanceId ||
      entry.submitting || entry.appliedUnsaved ||
      hasExplicitWorkspaceVerification(entry) ||
      !isUnrecordedWorkspaceDraft(entry)) {
    return { ok: false, reason: "Эта панель больше не содержит удаляемого черновика." };
  }
  if (entry.rawInputsByStep && entry.currentStepKey) {
    entry.rawInputsByStep[entry.currentStepKey] = {};
  }
  entry.dirty = false;
  if (entry === session) {
    setSession(null);
    if (!restoreParentSession()) {
      closeWorkspaceHost({ restoreFocus: false });
      document.dispatchEvent(new CustomEvent("action-workspace-visibility-changed"));
    }
  } else {
    const index = suspendedSessions.indexOf(entry);
    if (index >= 0) suspendedSessions.splice(index, 1);
  }
  return { ok: true };
}

export function getWorkspaceSessions() {
  return getAllWorkspaceSessions().filter((entry) => entry.workspaceType !== "incoming").map((entry) => ({
    workspaceSessionId: entry.workspaceSessionId,
    label: getWorkspaceSessionLabel(entry),
    workspaceType: entry.workspaceType,
    scenarioId: entry.scenarioId ?? null,
    dirty: entry.dirty === true,
    submitting: entry.submitting === true,
    draft: isUnrecordedWorkspaceDraft(entry),
    appliedUnsaved: entry.appliedUnsaved === true,
    readOnly: entry.readOnly === true,
    verificationRequired: entry.currentStep === "verification" ||
      entry.incomingDraft?.stage === "verification" ||
      entry.gentlingVerificationRequired === true ||
      entry.operationVerificationRequired === true,
    gentlingVerificationRequired: entry.gentlingVerificationRequired === true,
    minimized: entry.minimized === true,
    suspended: entry.suspended === true,
    sequenceId: entry.sequenceId ?? null,
    attackId: ["damage-input", "seeking-input"].includes(entry.currentStep)
      ? entry.attackId ?? null : null,
    stage: entry.currentStep ?? null,
    group: entry.appliedUnsaved ? "save-recovery"
      : ["damage-input", "seeking-input"].includes(entry.currentStep) ? "required"
        : isUnrecordedWorkspaceDraft(entry) ? "drafts" : "continuations",
  }));
}

export function getActiveWorkspaceSession() {
  if (!session || session.minimized || session.suspended) return null;
  return {
    workspaceSessionId: session.workspaceSessionId,
    appliedUnsaved: session.appliedUnsaved === true,
    dirty: session.dirty === true,
    submitting: session.submitting === true,
    stage: session.currentStep ?? null,
    verificationRequired: session.currentStep === "verification" ||
      session.incomingDraft?.stage === "verification" ||
      session.gentlingVerificationRequired === true ||
      session.operationVerificationRequired === true,
    readOnly: session.readOnly === true,
    gentlingVerificationRequired: session.gentlingVerificationRequired === true,
    workspaceType: session.workspaceType,
  };
}

export function getMinimizedWorkspaceSessions() {
  return getAllWorkspaceSessions()
    .filter((entry) => entry.workspaceType !== "incoming")
    .filter((entry) => entry.minimized || entry.suspended)
    .map((entry) => ({
      workspaceSessionId: entry.workspaceSessionId,
      label: getWorkspaceSessionLabel(entry),
      workspaceType: entry.workspaceType,
      scenarioId: entry.scenarioId ?? null,
      dirty: entry.dirty === true,
      draft: isUnrecordedWorkspaceDraft(entry),
      appliedUnsaved: entry.appliedUnsaved === true,
      minimized: entry.minimized === true,
      suspended: entry.suspended === true,
      sequenceId: entry.sequenceId ?? null,
      attackId: ["damage-input", "seeking-input"].includes(entry.currentStep)
        ? entry.attackId ?? null : null,
      stage: entry.currentStep ?? null,
      group: entry.appliedUnsaved ? "save-recovery"
        : ["damage-input", "seeking-input"].includes(entry.currentStep) ? "required"
          : isUnrecordedWorkspaceDraft(entry) ? "drafts" : "continuations",
    }));
}

export function getWorkspaceRecoverySessions() {
  return getAllWorkspaceSessions()
    .filter((entry) => isWorkspaceOwnerCurrent(entry.owner) &&
      entry.owner.appInstanceId === appInstanceId)
    .filter((entry) => entry.appliedUnsaved || hasExplicitWorkspaceVerification(entry))
    .map((entry) => ({
      workspaceSessionId: entry.workspaceSessionId,
      label: getWorkspaceSessionLabel(entry),
      recoveryKind: hasExplicitWorkspaceVerification(entry) ? "verification" : "save",
      workspaceType: entry.workspaceType,
    }));
}

export function getMinimizedWorkspaceSession() {
  return getMinimizedWorkspaceSessions()[0] ?? null;
}

export function initActionWorkspace() {
  return initWorkspaceHost({
    onAction: handleHostAction,
    onInput: updateInput,
    onSubmit: handleSubmit,
  });
}

export function getWorkspaceSessionForTests() {
  return session ? structuredClone(session) : null;
}







function handleHostAction(action, button) {
  handleAction(action, button);
}

export function openNormalAttack({ sequenceId = null, attackId = null, mode = "current", invoker = null } = {}) {
  const state = getState();
  const owner = getWorkspaceAttackContext();
  if (state.profile?.id !== "sara-velaris") return { ok: false, reason: "Эта атака доступна только в листе Сары." };
  if (!["current", "historical-damage"].includes(mode)) {
    return { ok: false, reason: "Неизвестный режим рабочей панели атаки." };
  }
  if (!isWorkspaceOwnerCurrent(owner)) {
    return { ok: false, reason: "Сеанс персонажа изменился. Рабочая панель не открыта." };
  }
  const explicitTarget = Boolean(sequenceId || attackId);
  const selected = findSequenceAndDamage(state, { sequenceId, attackId });
  if (selected.error) return { ok: false, reason: selected.error };
  const selectedSequence = selected.sequence ?? null;
  if (attackId && selected.attack?.id !== attackId) {
    return { ok: false, reason: "Удар не относится к выбранной последовательности." };
  }
  const historicalOnly = mode === "historical-damage";
  const historical = historicalOnly || selected.historical === true;
  if (!selectedSequence && !canOpenNewSequence(state)) {
    return { ok: false, reason: "Обычную атаку можно начать только в свой ход." };
  }
  if (historicalOnly && !selected.attack) {
    return { ok: false, reason: "Для исторического восстановления выберите удар, ожидающий записи урона." };
  }
  const currentOwnerSession = session &&
    session.owner.characterId === owner.characterId &&
    session.owner.sessionGeneration === owner.sessionGeneration &&
    session.owner.appInstanceId === appInstanceId;
  if (session && !currentOwnerSession) {
    return { ok: false, reason: "Рабочая панель относится к другому сеансу персонажа." };
  }
  if (currentOwnerSession && session.workspaceType === "attack") {
    if (!explicitTarget) {
      const currentSequence = getSequence(state);
      const sameLiveTurnDraft = !session.isExistingSequence &&
        session.currentStep === "attack-input" && !session.readOnly &&
        session.turnMarker === Number(state.ui?.turn?.turnNumber ?? 1) &&
        session.battleContext.battleId === (state.battleConsole?.current?.id ?? null) &&
        session.battleContext.ownTurnId === (state.battleConsole?.current?.ownTurnId ?? null) &&
        canOpenNewSequence(state);
      if (sameLiveTurnDraft || sequenceCurrentForAttack(currentSequence, state)) {
        return resumeWorkspace(session.workspaceSessionId);
      }
      if (session.dirty) {
        return { ok: false, reason: "Старый ввод сохранён отдельно. Продолжите его или закройте перед новой атакой." };
      }
      if (!suspendCurrentSession()) {
        return { ok: false, reason: "Сначала завершите сохранение текущего результата." };
      }
    }
    else {
      const sameSequence = selectedSequence?.id === session.sequenceId;
      const sameAttack = selected.attack
        ? selected.attack.id === session.attackId
        : sameSequence && !session.selectedDamage;
      if (sameSequence && sameAttack && session.historicalOnly === historicalOnly) {
        return resumeWorkspace(session.workspaceSessionId);
      }
    }
  }
  if (session && currentOwnerSession && session.dirty) {
    return { ok: false, reason: "Сначала завершите или сверните незаписанный ввод текущего удара." };
  }
  if (session && !suspendCurrentSession()) {
    return { ok: false, reason: "Сначала завершите сохранение текущего результата." };
  }
  if (!initWorkspaceHost({ onAction: handleAction, onInput: updateInput, onSubmit: handleSubmit })) {
    return { ok: false, reason: "Рабочая панель не смонтирована." };
  }
  const selectedAttack = selected.attack ?? null;
  const nextAttack = getUsedAttackSlots(selectedSequence);
  const attackIdForDraft = selectedAttack?.id ??
    selectedSequence?.resolvedAttacks?.[nextAttack]?.id ?? createId("sara-attack");
  const firstAttempt = !selectedSequence;
  const sequenceKind = selectedSequence?.kind ?? "attack-action";
  const available = !selectedSequence ||
    sequenceCurrentForAttack(selectedSequence, state, sequenceKind);
  setSession({
    workspaceSessionId: createId("attack-workspace"),
    workspaceType: "attack",
    owner: { ...owner, appInstanceId },
    battleContext: {
      battleId: state.battleConsole?.current?.id ?? null,
      ownTurnId: state.battleConsole?.current?.ownTurnId ?? null,
    },
    turnMarker: Number(state.ui?.turn?.turnNumber ?? 1),
    sequenceId: selectedSequence?.id ?? createId("sara-normal-attack"),
    sequenceKind,
    command: selectedSequence ? getCommandDescriptor(state, sequenceKind) : null,
    attackId: attackIdForDraft,
    confirmSeparateAction: false,
    seekingTask: selected.seeking ? {
      actionId: selectedSequence.id,
      attackId: selectedAttack.id,
      amendmentId: selected.amendment.paidOperationId,
    } : null,
    seekingOriginalRollMode: selected.seeking
      ? selected.amendment.original.rollMode : null,
    currentStep: selected.seeking ? "seeking-input" : selectedAttack ? "damage-input"
      : !historical && (!selectedSequence || available &&
        selectedSequence.status === "open" && nextAttack < selectedSequence.maximumAttacks)
        ? "attack-input" : "summary",
    currentStepKey: "",
    rawInputsByStep: {},
    operationIdsByIntent: {},
    relevantPreviewFingerprint: "",
    naturalExceptionOutcome: null,
    strikeParent: selectedAttack ? {
      sequenceId: selectedSequence.id,
      attackId: selectedAttack.id,
    } : null,
    dirty: false,
    submitting: false,
    minimized: false,
    deferredReconcile: false,
    appliedUnsaved: false,
    internalScrollByStep: {},
    returnTarget: null,
    mode: historical ? "historical-damage" : "current",
    historicalOnly,
    capabilities: {
      canRecordAttack: !historical && (!selectedSequence ||
        available && selectedSequence.status === "open" &&
        nextAttack < selectedSequence.maximumAttacks),
      canRecordDamage: Boolean(selectedAttack &&
        selectedAttack.damageStatus === "awaiting-damage"),
      canContinueSequence: !historicalOnly && Boolean(selectedSequence &&
        available && selectedSequence.status === "open" &&
        nextAttack < selectedSequence.maximumAttacks),
    },
    readOnly: historical || !available && !selected.seeking,
    isExistingSequence: Boolean(selectedSequence),
    firstAttempt,
    confirmationRequired: false,
    error: "",
    status: historicalOnly ? "Историческое восстановление: можно записать только ожидающий урон."
      : !available ? "Ход завершён. Оставшиеся атаки нельзя продолжить; сохранённые результаты доступны для просмотра." : "",
    selectedDamage: selectedAttack ? { sequence: selectedSequence, attack: selectedAttack } : null,
  });
  session.currentStepKey = selected.seeking
    ? stepKey("seeking-input", `${selectedAttack.id}:${selected.amendment.paidOperationId}`)
    : stepKey(session.currentStep, session.attackId);
  session.stepLabel = ({
    "attack-input": "Физический бросок · проверка попадания",
    "damage-input": "Физические кости урона",
    "seeking-input": "Seeking Strike · физический повторный бросок",
    "gentling-input": "Gentling Touch · замена слота Attack",
    checkpoint: "Результат записан · выберите продолжение",
    "strike-input": "Необязательная техника после записанного урона",
    summary: "Записанные удары и оставшиеся задачи",
  })[session.currentStep] ?? "Действие «Атака»";
  session.rawInputsByStep[session.currentStepKey] ??= {};
  session.relevantPreviewFingerprint = getNormalAttackFingerprint(state, session.sequenceId, firstAttempt);
  if (invoker) {
    invoker.dataset.workspaceInvoker = "normal-attack";
    session.returnTarget = { key: "normal-attack", top: invoker.getBoundingClientRect?.().top ?? null };
  }
  render();
  if (!openWorkspaceHost(invoker)) {
    setSession(null);
    return { ok: false, reason: "Не удалось открыть рабочую панель." };
  }
  return { ok: true, sessionId: session.workspaceSessionId };
}

export function openSaraBattleCommand(commandId, invoker = null, options = {}) {
  if (commandId === "deflect-strike" || commandId === "deflect-missile") {
    return openIncomingAttack(invoker, {
      source: commandId === "deflect-missile" ? "projectile" : "melee",
    });
  }

  if (commandId === "incoming-damage") {
    return openIncomingAttack(invoker, { mode: "direct-damage" });
  }
  if (commandId === "normal-attack") {
    return openNormalAttack({ sequenceId: options.sequenceId ?? null, invoker });
  }
  const state = getState();
  const owner = getWorkspaceAttackContext();
  const command = getCommandDescriptor(state, commandId);
  const pendingRollRecord = commandId.startsWith("pending-roll:")
    ? state.characterRolls?.records?.find((entry) =>
      entry.id === commandId.slice("pending-roll:".length)) ?? null
    : null;
  if (!command) return { ok: false, reason: "Неизвестная команда боевого пульта." };
  if (commandId === "character-roll" && options.rollPreset != null) {
    const preset = options.rollPreset;
    const placeholder = preset?.placeholder === true ||
      options.placeholder === true || options.rollPresetPlaceholder === true;
    const realPreset = !placeholder &&
      Object.prototype.hasOwnProperty.call(preset, "kind") &&
      Object.prototype.hasOwnProperty.call(preset, "id");
    if (realPreset && !getSaraRollBreakdown(
      state,
      preset.kind,
      preset.id,
    ).ok) {
      return { ok: false, reason: "Выбранный шаблон проверки недоступен." };
    }
  }
  if (!command.availability.enabled) {
    return { ok: false, reason: command.availability.reasonRu || "Команда сейчас недоступна." };
  }
  if (!isWorkspaceOwnerCurrent(owner)) {
    return { ok: false, reason: "Сеанс персонажа изменился. Команда не открыта." };
  }
  const sameOwner = session &&
    session.owner.characterId === owner.characterId &&
    session.owner.sessionGeneration === owner.sessionGeneration &&
    session.owner.appInstanceId === appInstanceId;
  if (session && !sameOwner) {
    return { ok: false, reason: "Рабочая панель относится к другому сеансу персонажа." };
  }
  if (sameOwner) {
    if (hasExplicitWorkspaceVerification(session)) {
      return { ok: false, reason: "Сначала завершите проверку текущей операции." };
    }
    if (commandId === "opportunity-unarmed" &&
        session.workspaceType === "attack" &&
        session.scenarioId === "opportunity-unarmed" &&
        session.opportunityIntent) {
      return resumeWorkspace(session.workspaceSessionId);
    }
    if (commandId === "opportunity-unarmed" &&
        (session.submitting || session.appliedUnsaved ||
         hasExplicitWorkspaceVerification(session))) {
      return { ok: false, reason: "Сначала завершите сохранение или проверку текущей операции." };
    }
    if (session.workspaceType === "command" && session.scenarioId === commandId) {
      if (commandId === "character-roll") {
        const preset = options.rollPreset;
        const placeholder = preset?.placeholder === true ||
          options.placeholder === true || options.rollPresetPlaceholder === true;
        const realPreset = preset != null && !placeholder &&
          Object.prototype.hasOwnProperty.call(preset, "kind") &&
          Object.prototype.hasOwnProperty.call(preset, "id");
        if (realPreset) {
          const kind = preset.kind;
          const id = preset.id;
          if (!getSaraRollBreakdown(state, kind, id).ok) {
            return { ok: false, reason: "Выбранный шаблон проверки недоступен." };
          }
          if (session.currentStep === "roll-pick") {
            session.currentStep = "command-input";
            session.currentStepKey = stepKey("command-input", commandId);
            session.stepLabel = "Подтверждение условий и запись результата";
            session.pickTab = placeholder
              ? kind === "saving-throw" ? "save" : "check"
              : kind === "saving-throw" ? "save"
                : SKILL_ID_META[id] ? "skill" : "check";
            session.fromPick = false;
            session.rollPresetLocked = true;
            session.error = "";
            session.dirty = false;
            session.rawInputsByStep[session.currentStepKey] = {
              kind,
              id,
              d20InputMode: "selected",
              rollMode: "preselected",
              firstD20: "",
              secondD20: "",
              spellSaveSource: false,
              advantageReason: "",
              disadvantageReason: "",
              timingConfirmed: false,
            };
            return resumeWorkspace(session.workspaceSessionId);
          }
          if (session.currentStep === "command-input") {
            const existing = session.rawInputsByStep?.[session.currentStepKey] ?? {};
            if (existing.kind !== kind || existing.id !== id) {
              return { ok: false, reason: "Уже открыт другой черновик проверки. Он сохранён; возобновите его или закройте перед сменой шаблона." };
            }
            session.pickTab = placeholder
              ? kind === "saving-throw" ? "save" : "check"
              : kind === "saving-throw" ? "save"
                : SKILL_ID_META[id] ? "skill" : "check";
            session.fromPick = false;
            session.rollPresetLocked = true;
          }
        } else if (placeholder) {
          const kind = preset?.kind ?? options.kind;
          if (session.currentStep === "roll-pick") {
            session.pickTab = kind === "saving-throw" ? "save" : "check";
            session.fromPick = false;
            session.rollPresetLocked = false;
            session.error = "";
            session.forceWorkspaceBodyRender = true;
            return resumeWorkspace(session.workspaceSessionId);
          }
        }
      }
      return resumeWorkspace(session.workspaceSessionId);
    }
    if (!suspendCurrentSession()) {
      return { ok: false, reason: "Сначала завершите сохранение текущего результата." };
    }
  }
  if (!initWorkspaceHost({ onAction: handleAction, onInput: updateInput, onSubmit: handleSubmit })) {
    return { ok: false, reason: "Рабочая панель не смонтирована." };
  }
  setSession({
    workspaceSessionId: createId("battle-command"),
    workspaceType: "command",
    scenarioId: commandId,
    command,
    owner: { ...owner, appInstanceId },
    battleContext: {
      battleId: state.battleConsole?.current?.id ?? null,
      ownTurnId: state.battleConsole?.current?.ownTurnId ?? null,
    },
    turnMarker: Number(state.ui?.turn?.turnNumber ?? 1),
    sequenceId: createId(`sara-${commandId}`),
    sequenceKind: commandId,
    attackId: createId("sara-attack"),
    currentStep: pendingRollRecord ? "roll-result"
      : commandId === "character-roll" ? "roll-pick" : "command-input",
    currentStepKey: stepKey(pendingRollRecord ? "roll-result"
      : commandId === "character-roll" ? "roll-pick" : "command-input", commandId),
    rawInputsByStep: {},
    operationIdsByIntent: {},
    relevantPreviewFingerprint: "",
    dirty: false,
    submitting: false,
    minimized: false,
    deferredReconcile: false,
    appliedUnsaved: false,
    internalScrollByStep: {},
    returnTarget: null,
    expectedConcentration: String(state.combat?.concentration ?? ""),
    rollRecord: pendingRollRecord,
    resultMessage: pendingRollRecord ? `${pendingRollRecord.label}: итог ${pendingRollRecord.total}.` : "",
    capabilities: {
      canRecordAttack: false,
      canRecordDamage: false,
      canContinueSequence: false,
    },
    stepLabel: "Подтверждение условий и запись результата",
    error: "",
    status: "",
  });
  if (commandId === "character-roll") {
    const preset = options.rollPreset ?? {};
    const placeholder = preset.placeholder === true ||
      options.placeholder === true || options.rollPresetPlaceholder === true;
    const realPreset = !placeholder &&
      Object.prototype.hasOwnProperty.call(preset, "kind") &&
      Object.prototype.hasOwnProperty.call(preset, "id");
    const kind = preset.kind ?? "ability-check";
    const id = preset.id ?? "strength";
    session.pickTab = placeholder
      ? kind === "saving-throw" ? "save" : "check"
      : kind === "saving-throw" ? "save"
        : SKILL_ID_META[id] ? "skill" : "check";
    session.fromPick = false;
    session.battleQuickRollEntry = options.battleQuickEntry === true ||
      invoker?.dataset?.battleRollEntry === "quick" ||
      invoker?.dataset?.battleRollShortcut === "all";
    session.rollPresetLocked = realPreset;
    if (pendingRollRecord) {
      session.rawInputsByStep[session.currentStepKey] = {};
    } else if (realPreset) {
      session.currentStep = "command-input";
      session.currentStepKey = stepKey("command-input", commandId);
      session.stepLabel = "Подтверждение условий и запись результата";
      session.rawInputsByStep[session.currentStepKey] = {
        kind,
        id,
        d20InputMode: "selected",
        rollMode: "preselected",
        firstD20: "",
        secondD20: "",
        spellSaveSource: false,
        advantageReason: "",
        disadvantageReason: "",
        timingConfirmed: false,
      };
    } else {
      session.currentStep = "roll-pick";
      session.currentStepKey = stepKey("roll-pick", commandId);
      session.stepLabel = "Выберите проверку или спасбросок";
      session.rawInputsByStep[session.currentStepKey] = { kind, id };
    }
  }
  if (commandId === "currency-editor") {
    const inventory = state.inventory ?? {};
    const known = inventory.currencyStatus !== "Не заполнено" &&
      ["cp", "sp", "ep", "gp", "pp"].every((key) =>
        Number.isSafeInteger(inventory.currency?.[key]) && inventory.currency[key] >= 0);
    const currency = known ? inventory.currency : { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 };
    session.currencyDrafts = {
      set: Object.fromEntries(["cp", "sp", "ep", "gp", "pp"].map((key) =>
        [`amount-${key}`, String(currency[key])]))
      ,add: Object.fromEntries(["cp", "sp", "ep", "gp", "pp"].map((key) =>
        [`amount-${key}`, "0"]))
      ,subtract: Object.fromEntries(["cp", "sp", "ep", "gp", "pp"].map((key) =>
        [`amount-${key}`, "0"]))
    };
    session.rawInputsByStep[session.currentStepKey] = {
      mode: "set",
      ...session.currencyDrafts.set,
    };
  }
  if (commandId === "completed-rest" &&
      ["short", "long"].includes(options.restKind)) {
    session.rawInputsByStep[session.currentStepKey] = { kind: options.restKind };
  }
  if (commandId.startsWith("potion-use:")) {
    session.rawInputsByStep[session.currentStepKey] = { target: "self" };
  }
  if (commandId === "opportunity-unarmed") {
    const battle = state.battleConsole?.current ?? null;
    session.workspaceType = "attack";
    session.sequenceKind = "reaction-unarmed";
    session.firstAttempt = true;
    session.isExistingSequence = false;
    session.currentStep = "attack-input";
    session.currentStepKey = stepKey("attack-input", session.attackId);
    session.command = { ...session.command, titleRu: "Провоцированная атака" };
    session.opportunityIntent = {
      owner: { ...session.owner },
      workspaceSessionId: session.workspaceSessionId,
      sequenceId: session.sequenceId,
      attackId: session.attackId,
      operationId: createId("opportunity-operation"),
      battleId: battle?.id ?? null,
      phaseAtOpen: battle?.phase ?? "waiting",
      ownTurnId: battle?.phase === "own-turn" ? battle.ownTurnId : null,
      turnMarker: Number(state.ui?.turn?.turnNumber ?? 1),
      previewFingerprint: getRelevantFingerprint(state, session.sequenceId, true),
      parentFeature: "opportunity-attack",
      opportunityEntry: true,
    };
    session.capabilities = {
      canRecordAttack: true,
      canRecordDamage: false,
      canContinueSequence: false,
    };
    session.relevantPreviewFingerprint = getRelevantFingerprint(
      state, session.sequenceId, true,
    );
    session.rawInputsByStep[session.currentStepKey] = {
      profileId: "unarmed",
      rollMode: "normal",
      firstD20: "",
      secondD20: "",
    };
  }
  if (invoker) {
    invoker.dataset.workspaceInvoker = `battle-command-${commandId}`;
    session.returnTarget = {
      key: `battle-command-${commandId}`,
      top: invoker.getBoundingClientRect?.().top ?? null,
    };
  }
  render();
  if (!openWorkspaceHost(invoker)) {
    setSession(null);
    return { ok: false, reason: "Не удалось открыть рабочую панель." };
  }
  return { ok: true, sessionId: session.workspaceSessionId };
}

export function openSaraTechniqueApplication(techniqueId, invoker = null) {
  const commandId = `monk-technique:${techniqueId}`;
  if (invoker) invoker.dataset.workspaceInvoker = `technique-use:${techniqueId}`;
  return openSaraBattleCommand(commandId, invoker);
}
