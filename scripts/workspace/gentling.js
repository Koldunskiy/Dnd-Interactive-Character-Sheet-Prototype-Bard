import {
  getWorkspaceAttackSequence,
  getNormalAttackFingerprint,
  isWorkspaceOwnerCurrent,
  buildWorkspaceGentlingMechanicsBasis,
  previewWorkspaceCompletedGentlingTouch,
  submitWorkspaceCompletedGentlingTouch,
  readWorkspaceCompletedGentlingTouchReceipt,
} from "./attack-adapter.js";
import {
  getUsedAttackSlots,
} from "../actions/combat-actions.js";
import {
  getWorkspaceHost,
} from "./host.js";
import {
  getState,
} from "../state.js";
import {
  getEffectiveSelectedTechniqueIds,
} from "../selectors/techniques.js";
import { session, createId } from "./session-store.js";
import { stepKey } from "./session-helpers.js";
import { sequenceCurrentForAttack } from "./command-descriptors.js";
import { render, setStep } from "./view.js";
import { parseForm } from "./session-input.js";
import { refreshWorkspaceOwnerRevision, requireCurrentOwnerSession, setError, stableRequestString } from "./attack-submit.js";

export function beginGentlingTouchRoute() {
  if (!session || session.workspaceType !== "attack" ||
      !["attack-input", "checkpoint"].includes(session.currentStep) ||
      session.sequenceKind !== "attack-action" ||
      session.submitting || session.appliedUnsaved || session.readOnly ||
      session.historicalOnly || !requireCurrentOwnerSession()) return;
  const state = getState();
  if (!getEffectiveSelectedTechniqueIds(state).has("ll-monk:gentling-touch")) return;
  const sequence = getWorkspaceAttackSequence(state, session.sequenceId);
  const sequences = state.monk?.combatAssistant?.activeSequences ?? [];
  const battle = state.battleConsole?.current ?? null;
  const usedSlots = sequence ? getUsedAttackSlots(sequence) : 0;
  if (battle && battle.phase !== "own-turn" ||
      sequence && (sequence.kind !== "attack-action" || sequence.status !== "open" ||
        sequence.battleId !== (battle?.id ?? null) ||
        sequence.ownTurnId !== (battle?.phase === "own-turn" ? battle.ownTurnId : null) ||
        Number(sequence.turnMarker) !== Number(state.ui?.turn?.turnNumber ?? 1) ||
        usedSlots >= sequence.maximumAttacks) ||
      !sequence && sequences.some((entry) => entry.id === session.sequenceId ||
        entry.status === "open" && !(
          entry.kind === "flurry" || entry.kind === "bonus-unarmed"
        ))) {
    setError("Текущая последовательность Attack недоступна для Gentling Touch.");
    render();
    return;
  }
  const draftValues = session.rawInputsByStep?.[session.currentStepKey] ?? {};
  const expectedMechanicsBasis = buildWorkspaceGentlingMechanicsBasis(state, sequence);
  const returnTo = {
    step: session.currentStep,
    attackId: session.attackId,
    stepKey: session.currentStepKey,
    dirty: session.dirty,
  };
  const owner = { ...session.owner };
  const sequenceId = sequence?.id ?? session.sequenceId;
  const slotNumber = usedSlots + 1;
  const intent = {
    operationId: createId("gentling-slot"),
    sequenceId,
    expectedSequenceExists: Boolean(sequence),
    expectedUsedSlots: usedSlots,
    slotNumber,
    draftKey: stepKey("gentling-input",
      `${sequenceId}:slot:${slotNumber}:${createId("gentling-draft")}`),
    battleId: battle?.id ?? null,
    phaseAtOpen: battle?.phase ?? "waiting",
    ownTurnId: battle?.phase === "own-turn" ? battle.ownTurnId : null,
    turnMarker: Number(state.ui?.turn?.turnNumber ?? 1),
    expectedMechanicsBasis,
    confirmSeparateAction: draftValues.confirmSeparateAction === true,
    owner,
    workspaceSessionId: session.workspaceSessionId,
    returnTo,
  };
  session.gentlingIntent = intent;
  session.error = "";
  session.rawInputsByStep[intent.draftKey] = {
    extraKi: "0", targetHp: "", sum: "",
  };
  session.dirty = true;
  setStep("gentling-input", session.attackId, intent.draftKey);
}

export function submitGentlingTouch() {
  if (!session || session.workspaceType !== "attack" ||
      session.currentStep !== "gentling-input" ||
      session.submitting || session.appliedUnsaved || session.readOnly ||
      !requireCurrentOwnerSession()) return;
  const form = getWorkspaceHost()?.querySelector('[data-workspace-form="gentling"]');
  if (!form) return;
  if (!form.checkValidity()) {
    form.reportValidity?.();
    return;
  }
  const values = parseForm(form);
  session.rawInputsByStep[session.currentStepKey] = values;
  session.dirty = true;
  const intent = session.gentlingIntent;
  if (!intent || intent.workspaceSessionId !== session.workspaceSessionId ||
      intent.sequenceId !== session.sequenceId ||
      intent.owner.characterId !== session.owner.characterId ||
      intent.owner.sessionGeneration !== session.owner.sessionGeneration) {
    session.readOnly = true;
    session.gentlingStale = true;
    setError("Контекст Gentling Touch изменился. Ввод сохранён; повторное применение заблокировано.");
    render();
    return;
  }
  const request = {
    sequenceId: intent.sequenceId,
    sequenceKind: "attack-action",
    battleId: intent.battleId,
    phaseAtOpen: intent.phaseAtOpen,
    ownTurnId: intent.ownTurnId,
    turnMarker: intent.turnMarker,
    expectedSequenceExists: intent.expectedSequenceExists,
    expectedUsedSlots: intent.expectedUsedSlots,
    expectedMechanicsBasis: intent.expectedMechanicsBasis,
    confirmSeparateAction: intent.confirmSeparateAction,
    extraKi: values.extraKi,
    targetHp: values.targetHp,
    sum: values.sum,
  };
  let preview;
  try {
    preview = previewWorkspaceCompletedGentlingTouch(getState(), request);
  } catch (error) {
    setError(error?.message ?? "Gentling Touch preview failed.");
    render();
    return;
  }
  if (!preview.ok || preview.stage !== "complete") {
    if (["stale-context", "stale-slot", "sequence-conflict",
      "revalidation-required", "unavailable"].includes(preview.code)) {
      session.readOnly = true;
      session.gentlingStale = true;
    }
    setError(preview.reason ?? "Gentling Touch result is not ready.");
    render();
    return;
  }
  const result = runCompletedGentlingMutation(session, preview.request, intent.operationId);
  if (result.status === "replaced" || session?.workspaceSessionId !== intent.workspaceSessionId ||
      !isWorkspaceOwnerCurrent(intent.owner)) return;
  if (result.status === "verification-required") {
    session.readOnly = true;
    session.operationVerificationRequired = true;
    session.gentlingVerificationRequired = true;
    setError("Не удалось подтвердить применение Gentling Touch. Повтор заблокирован; проверьте запись и сохраните состояние.");
    render();
    return;
  }
  if (result.status !== "applied" && result.status !== "replayed") {
    if (result.reason === "stale-session" || result.reason === "operation-collision") {
      session.readOnly = true;
      session.gentlingStale = true;
    }
    setError(result.reason ?? "Gentling Touch не применён.");
    render();
    return;
  }
  refreshWorkspaceOwnerRevision();
  const stateAfter = getState();
  const sequenceAfter = getWorkspaceAttackSequence(stateAfter, intent.sequenceId);
  let receipt;
  try {
    receipt = readWorkspaceCompletedGentlingTouchReceipt(stateAfter, intent.operationId);
  } catch (error) {
    session.readOnly = true;
    session.gentlingVerificationRequired = true;
    setError(error?.message ?? "Gentling Touch receipt inspection failed.");
    render();
    return;
  }
  if (receipt?.conflict || !receipt ||
      receipt.sequence?.id !== intent.sequenceId ||
      receipt.result?.slotNumber !== intent.slotNumber) {
    session.readOnly = true;
    session.gentlingVerificationRequired = true;
    setError("Gentling Touch записан, но результат не удалось однозначно отобразить.");
    render();
    return;
  }
  session.dirty = false;
  if (result.status !== "replayed") {
    session.appliedUnsaved = result.persistence?.ok === false;
  }
  session.gentlingRecovery = session.appliedUnsaved
    ? { sequenceId: intent.sequenceId, operationId: intent.operationId }
    : null;
  session.gentlingIntent = null;
  session.capabilities.canContinueSequence = Boolean(sequenceAfter &&
    sequenceAfter.status === "open" &&
    getUsedAttackSlots(sequenceAfter) < sequenceAfter.maximumAttacks);
  if (session.appliedUnsaved) {
    session.currentStep = "summary";
    session.currentStepKey = stepKey("summary", session.sequenceId);
    session.capabilities.canRecordAttack = false;
  } else if (session.capabilities.canContinueSequence) {
    const nextId = createId("sara-attack");
    session.attackId = nextId;
    session.rawInputsByStep[stepKey("attack-input", nextId)] ??= {};
    session.currentStep = "attack-input";
    session.currentStepKey = stepKey("attack-input", nextId);
    session.isExistingSequence = true;
    session.firstAttempt = false;
    session.relevantPreviewFingerprint = getNormalAttackFingerprint(
      stateAfter, session.sequenceId, false,
    );
    session.confirmationRequired = false;
    session.strikeParent = null;
    session.selectedDamage = null;
    session.capabilities.canRecordAttack = true;
  } else {
    session.currentStep = "summary";
    session.currentStepKey = stepKey("summary", session.sequenceId);
    session.capabilities.canRecordAttack = false;
  }
  render();
}

function runCompletedGentlingMutation(capturedSession, request, operationIdValue) {
  const sessionId = capturedSession.workspaceSessionId;
  let preview;
  try {
    preview = previewWorkspaceCompletedGentlingTouch(getState(), request);
  } catch (error) {
    return { status: "rejected", reason: error?.message ?? "Gentling Touch preview failed." };
  }
  if (!preview.ok || preview.stage !== "complete") {
    return { status: "rejected", reason: preview.reason };
  }
  if (session !== capturedSession || !isWorkspaceOwnerCurrent(capturedSession.owner)) {
    return { status: "replaced" };
  }
  refreshWorkspaceOwnerRevision();
  const owner = { ...capturedSession.owner };
  let result;
  let thrown = null;
  capturedSession.submitting = true;
  try {
    result = submitWorkspaceCompletedGentlingTouch(owner, preview.request, operationIdValue);
  } catch (error) {
    thrown = error;
  } finally {
    if (session === capturedSession && session.workspaceSessionId === sessionId &&
        isWorkspaceOwnerCurrent(owner)) capturedSession.submitting = false;
  }
  if (session !== capturedSession || session.workspaceSessionId !== sessionId ||
      !isWorkspaceOwnerCurrent(owner)) return { status: "replaced" };
  if (!thrown) return result;
  try {
    const receipt = readWorkspaceCompletedGentlingTouchReceipt(getState(), operationIdValue);
    if (receipt && !receipt.conflict &&
        stableRequestString(receipt.request) === stableRequestString(preview.request)) {
      return { status: "applied", recovered: true, persistence: { ok: false } };
    }
  } catch {
    return { status: "verification-required", error: thrown };
  }
  return { status: "verification-required", error: thrown };
}

export function cancelGentlingDraft() {
  if (!session || session.currentStep !== "gentling-input" ||
      session.submitting || session.appliedUnsaved || session.readOnly ||
      session.gentlingVerificationRequired || !requireCurrentOwnerSession()) return;
  const intent = session.gentlingIntent;
  const state = getState();
  const sequences = state.monk?.combatAssistant?.activeSequences ?? [];
  const matches = sequences.filter((entry) => entry.id === intent?.sequenceId);
  const sequence = matches[0] ?? null;
  const battle = state.battleConsole?.current ?? null;
  const contextCurrent = intent &&
    intent.workspaceSessionId === session.workspaceSessionId &&
    intent.owner.characterId === session.owner.characterId &&
    intent.owner.sessionGeneration === session.owner.sessionGeneration &&
    matches.length <= 1 &&
    Boolean(sequence) === intent.expectedSequenceExists &&
    (!sequence || sequence.status === "open" &&
      sequence.kind === "attack-action" &&
      getUsedAttackSlots(sequence) === intent.expectedUsedSlots) &&
    (sequence || !sequences.some((entry) => entry.status === "open" &&
      !["flurry", "bonus-unarmed"].includes(entry.kind))) &&
    buildWorkspaceGentlingMechanicsBasis(state, sequence) ===
      intent.expectedMechanicsBasis &&
    (battle?.id ?? null) === intent.battleId &&
    (battle?.phase ?? "waiting") === intent.phaseAtOpen &&
    (battle?.phase === "own-turn" ? battle.ownTurnId : null) === intent.ownTurnId &&
    Number(state.ui?.turn?.turnNumber ?? 1) === intent.turnMarker;
  session.gentlingIntent = null;
  session.error = "";
  if (contextCurrent && intent.returnTo) {
    session.currentStep = intent.returnTo.step;
    session.attackId = intent.returnTo.attackId;
    session.currentStepKey = intent.returnTo.stepKey;
    session.dirty = intent.returnTo.dirty === true;
    session.stepLabel = ({
      "attack-input": "Физический бросок · проверка попадания",
      checkpoint: "Результат записан · выберите продолжение",
    })[session.currentStep] ?? session.stepLabel;
  } else {
    session.currentStep = "summary";
    session.currentStepKey = stepKey("summary", session.sequenceId);
    session.readOnly = true;
    session.dirty = false;
    session.error = "Исходный контекст изменился. Черновик отменён; доступен только просмотр.";
  }
  render();
}

export function continueAfterGentlingPersistence(active, state) {
  if (session !== active || !active.gentlingRecovery ||
      !isWorkspaceOwnerCurrent(active.owner)) return;
  const { sequenceId, operationId: receiptId } = active.gentlingRecovery;
  active.appliedUnsaved = false;
  try {
    const receipt = readWorkspaceCompletedGentlingTouchReceipt(state, receiptId);
    if (!receipt || receipt.conflict || receipt.sequence?.id !== sequenceId) {
      active.readOnly = true;
      active.gentlingVerificationRequired = true;
      active.error = "Сохранение выполнено, но Gentling Touch не удалось подтвердить.";
      return;
    }
    const sequence = getWorkspaceAttackSequence(state, sequenceId);
    active.gentlingRecovery = null;
    active.status = "Сохранение выполнено.";
    if (sequence && sequence.status === "open" &&
        sequenceCurrentForAttack(sequence, state) &&
        getUsedAttackSlots(sequence) < sequence.maximumAttacks) {
      const attackId = createId("sara-attack");
      active.attackId = attackId;
      active.rawInputsByStep[stepKey("attack-input", attackId)] = {};
      active.currentStep = "attack-input";
      active.currentStepKey = stepKey("attack-input", attackId);
      active.isExistingSequence = true;
      active.firstAttempt = false;
      active.readOnly = false;
      active.capabilities.canContinueSequence = true;
      active.capabilities.canRecordAttack = true;
      active.relevantPreviewFingerprint = getNormalAttackFingerprint(state, sequenceId, false);
      active.confirmationRequired = false;
      return;
    }
    active.currentStep = "summary";
    active.currentStepKey = stepKey("summary", sequenceId);
    active.readOnly = true;
    active.capabilities.canContinueSequence = false;
    active.capabilities.canRecordAttack = false;
  } catch (error) {
    active.readOnly = true;
    active.gentlingVerificationRequired = true;
    active.error = `Сохранение выполнено; проверка Gentling Touch не удалась: ${
      error instanceof Error ? error.message : String(error)
    }`;
  }
}
