import {
  getWorkspaceAttackSequence,
  getCurrentWorkspaceStrikeParent,
  isWorkspaceOwnerCurrent,
  calculateWorkspaceDamagePreview,
  previewWorkspaceCompletedNormalAttack,
  previewWorkspaceCompletedBonusAttack,
  previewWorkspaceCompletedOpportunityAttack,
  previewWorkspaceCompletedSeekingStrike,
  submitWorkspaceDamage,
  markWorkspaceDamageOutside,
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
import { session } from "./session-store.js";
import { stepKey } from "./session-helpers.js";
import { getRelevantFingerprint } from "./command-descriptors.js";
import { render, setStep } from "./view.js";
import { parseForm } from "./session-input.js";
import { operationId, refreshWorkspaceOwnerRevision, requireOwner, runCompletedBonusMutation, runCompletedNormalMutation, runCompletedOpportunityMutation, setError } from "./attack-submit.js";
import { submitCompletedSeeking } from "./seeking.js";

export function submitDamage() {
  if (!session || session.currentStep !== "damage-input" ||
      session.submitting || session.appliedUnsaved ||
      (session.readOnly && (session.pendingAttackIntent || session.pendingSeekingIntent)) ||
      !requireOwner()) return;
  const form = getWorkspaceHost()?.querySelector('[data-workspace-form="damage"]');
  if (!form || !session.selectedDamage) return;
  const values = parseForm(form);
  session.rawInputsByStep[session.currentStepKey] = values;
  session.dirty = true;
  const { sequence, attack } = session.selectedDamage;
  if (session.pendingSeekingIntent) {
    const intent = session.pendingSeekingIntent;
    if (intent.workspaceSessionId !== session.workspaceSessionId ||
        intent.actionId !== session.sequenceId || intent.attackId !== session.attackId ||
        !isWorkspaceOwnerCurrent(intent.owner)) {
      session.readOnly = true;
      setError("Контекст Seeking Strike изменился; урон не применён.");
      render();
      return;
    }
    const rolls = attack.critical
      ? [values.damage1 ?? "", values.damage2 ?? ""]
      : [values.damage1 ?? ""];
    const request = { ...intent.request, damageRolls: rolls };
    const preview = previewWorkspaceCompletedSeekingStrike(getState(), request);
    if (!preview.ok || preview.stage !== "complete") {
      setError(preview.reason ?? "Полный результат замены Seeking Strike не готов.");
      render();
      return;
    }
    submitCompletedSeeking(intent, preview.request);
    return;
  }
  if (session.pendingAttackIntent?.opportunity && session.opportunityIntent) {
    const intent = session.pendingAttackIntent;
    const opportunity = session.opportunityIntent;
    const rolls = attack.critical
      ? [values.damage1 ?? "", values.damage2 ?? ""]
      : [values.damage1 ?? ""];
    if (intent.workspaceSessionId !== session.workspaceSessionId ||
        intent.operationId !== opportunity.operationId ||
        opportunity.workspaceSessionId !== session.workspaceSessionId ||
        opportunity.attackId !== session.attackId ||
        !isWorkspaceOwnerCurrent(intent.owner) ||
        !isWorkspaceOwnerCurrent(opportunity.owner)) {
      session.readOnly = true;
      setError("Сеанс провоцированной атаки изменился; урон не применён.");
      render();
      return;
    }
    const currentFingerprint = getRelevantFingerprint(
      getState(), opportunity.sequenceId, true,
    );
    if (currentFingerprint !== intent.previewFingerprint) {
      opportunity.previewFingerprint = currentFingerprint;
      intent.previewFingerprint = currentFingerprint;
      session.relevantPreviewFingerprint = currentFingerprint;
      session.confirmationRequired = true;
      session.pendingAttackIntent = null;
      session.selectedDamage = null;
      session.currentStep = "attack-input";
      session.currentStepKey = stepKey("attack-input", opportunity.attackId);
      setError("Профиль или боевой контекст изменился. Проверьте атаку и подтвердите исход заново.");
      render();
      return;
    }
    const request = { ...intent.request, damageRolls: rolls };
    const preview = previewWorkspaceCompletedOpportunityAttack(getState(), request);
    if (!preview.ok || preview.stage !== "complete") {
      setError(preview.reason ?? "Полный результат провоцированной атаки не готов.");
      render();
      return;
    }
    const normalizedRequest = preview.request;
    opportunity.normalizedRequest = normalizedRequest;
    intent.request = normalizedRequest;
    const result = runCompletedOpportunityMutation(session, normalizedRequest, intent.operationId);
    if (result.status === "replaced" ||
        session?.workspaceSessionId !== intent.workspaceSessionId ||
        !isWorkspaceOwnerCurrent(intent.owner)) return;
    if (result.status === "verification-required") {
      session.readOnly = true;
      session.operationVerificationRequired = true;
      setError("Не удалось подтвердить применение атаки. Повтор заблокирован; ввод сохранён.");
      render();
      return;
    }
    if (result.status !== "applied" && result.status !== "replayed") {
      setError(result.reason);
      render();
      return;
    }
    refreshWorkspaceOwnerRevision();
    const after = getState();
    const committedSequence = getWorkspaceAttackSequence(after, normalizedRequest.sequenceId);
    const committedAttack = committedSequence?.resolvedAttacks?.find((entry) =>
      entry.id === normalizedRequest.attackId);
    session.pendingAttackIntent = null;
    session.opportunityIntent = null;
    session.selectedDamage = null;
    session.dirty = false;
    session.appliedUnsaved = result.recovered === true
      ? true
      : result.status === "replayed" ? session.appliedUnsaved : result.persistence?.ok === false;
    session.strikeParent = committedAttack
      ? { sequenceId: committedSequence.id, attackId: committedAttack.id } : null;
    session.status = "Атака и физический урон записаны.";
    session.confirmSeparateAction = false;
    setStep("checkpoint", normalizedRequest.attackId);
    return;
  }
  if (session.pendingAttackIntent &&
      ["attack-action", "flurry", "bonus-unarmed"].includes(session.sequenceKind)) {
    const rolls = attack.critical
      ? [values.damage1 ?? "", values.damage2 ?? ""]
      : [values.damage1 ?? ""];
    const intent = session.pendingAttackIntent;
    const request = { ...intent.request, damageRolls: rolls };
    const currentFingerprint = getRelevantFingerprint(
      getState(), request.sequenceId, session.firstAttempt,
    );
    if (currentFingerprint !== intent.previewFingerprint) {
      session.pendingAttackIntent = null;
      session.selectedDamage = null;
      session.currentStep = "attack-input";
      session.currentStepKey = stepKey("attack-input", session.attackId);
      session.relevantPreviewFingerprint = currentFingerprint;
      session.confirmationRequired = true;
      session.dirty = true;
      setError("Профиль или боевой контекст изменился. Проверьте атаку и подтвердите исход заново.");
      render();
      return;
    }
    const bonusSequence = session.sequenceKind === "flurry" ||
      session.sequenceKind === "bonus-unarmed";
    const preview = bonusSequence
      ? previewWorkspaceCompletedBonusAttack(getState(), request)
      : previewWorkspaceCompletedNormalAttack(getState(), request);
    if (!preview.ok || preview.stage !== "complete") {
      setError(preview.reason ?? "Полный результат атаки ещё не готов.");
      render();
      return;
    }
    const result = bonusSequence
      ? runCompletedBonusMutation(session, request, intent.operationId)
      : runCompletedNormalMutation(session, request, intent.operationId);
    if (result.status === "replaced" ||
        session?.workspaceSessionId !== intent.workspaceSessionId ||
        !isWorkspaceOwnerCurrent(intent.owner)) return;
    if (result.status === "verification-required") {
      session.readOnly = true;
      session.operationVerificationRequired = true;
      setError("Не удалось подтвердить применение атаки. Повтор заблокирован; проверьте запись и сохраните состояние.");
      render();
      return;
    }
    if (result.status !== "applied" && result.status !== "replayed") {
      setError(result.reason);
      render();
      return;
    }
    refreshWorkspaceOwnerRevision();
    const after = getState();
    const committedSequence = getWorkspaceAttackSequence(after, request.sequenceId) ??
      after.monk?.combatAssistant?.activeSequences?.findLast?.((sequence) =>
        Array.isArray(sequence.resolvedAttacks) && sequence.resolvedAttacks.length > 0);
    const committedAttack = getWorkspaceAttackSequence(after, request.sequenceId)?.resolvedAttacks?.find((entry) =>
      entry.id === request.attackId) ??
      committedSequence?.resolvedAttacks?.at(-1);
    const canContinue = Boolean(committedSequence &&
      committedSequence.status === "open" &&
      getUsedAttackSlots(committedSequence) < committedSequence.maximumAttacks);
    session.capabilities.canContinueSequence = canContinue;
    session.capabilities.canRecordAttack = canContinue;
    session.pendingAttackIntent = null;
    session.selectedDamage = null;
    session.dirty = false;
    session.appliedUnsaved = result.recovered === true
      ? true
      : result.status === "replayed"
        ? session.appliedUnsaved
        : result.persistence?.ok === false;
    session.strikeParent = committedAttack
      ? { sequenceId: committedSequence.id, attackId: committedAttack.id } : null;
    session.status = "Атака и урон записаны.";
    session.confirmSeparateAction = false;
    setStep("checkpoint", request.attackId);
    return;
  }
  if (attack.damageStatus !== "awaiting-damage") {
    setError("Этот урон уже разрешён; повторная запись не выполняется.");
    render();
    return;
  }
  const rolls = attack.critical
    ? [values.damage1 ?? "", values.damage2 ?? ""]
    : [values.damage1 ?? ""];
  const preview = calculateWorkspaceDamagePreview(attack.profileSnapshot, rolls, attack.critical);
  if (!preview.ok) {
    setError(preview.reason);
    render();
    return;
  }
  session.submitting = true;
  const result = submitWorkspaceDamage(
    session.owner,
    sequence.id,
    attack.id,
    rolls,
    operationId(`damage:${attack.id}`),
  );
  session.submitting = false;
  if (result.status !== "applied") {
    setError(result.reason);
    render();
    return;
  }
  refreshWorkspaceOwnerRevision();
  const after = getState();
  const recordedParent = getCurrentWorkspaceStrikeParent(after, sequence.id, attack.id);
  session.appliedUnsaved = result.persistence?.ok === false;
  session.dirty = false;
  session.selectedDamage = null;
  session.strikeParent = recordedParent
    ? { sequenceId: sequence.id, attackId: attack.id }
    : null;
  session.status = session.appliedUnsaved ? "Урон применён, но ещё не сохранён." : "Физический урон записан.";
  setStep("checkpoint", attack.id);
}

export function markDamageOutside() {
  if (!session || session.submitting || session.appliedUnsaved ||
      session.readOnly && (session.pendingAttackIntent || session.pendingSeekingIntent) ||
      session.pendingAttackIntent || session.pendingSeekingIntent ||
      session.currentStep !== "damage-input" || !session.selectedDamage ||
      !requireOwner()) return;
  const { sequence, attack } = session.selectedDamage;
  session.submitting = true;
  const result = markWorkspaceDamageOutside(
    session.owner,
    sequence.id,
    attack.id,
    operationId(`outside:${attack.id}`),
  );
  session.submitting = false;
  if (result.status !== "applied") {
    setError(result.reason);
    render();
    return;
  }
  refreshWorkspaceOwnerRevision();
  const after = getState();
  const recordedParent = getCurrentWorkspaceStrikeParent(after, sequence.id, attack.id);
  session.appliedUnsaved = result.persistence?.ok === false;
  session.selectedDamage = null;
  session.strikeParent = recordedParent
    ? { sequenceId: sequence.id, attackId: attack.id }
    : null;
  session.dirty = false;
  session.status = session.appliedUnsaved ? "Урон учтён вне приложения, изменение не сохранено." : "Урон учтён вне приложения.";
  setStep("checkpoint", attack.id);
  session.capabilities.canRecordDamage = false;
}
