import {
  getWorkspaceAttackSequence,
  getCurrentWorkspaceStrikeParent,
  getWorkspaceAttackContext,
  isWorkspaceOwnerCurrent,
  calculateWorkspaceAttackPreview,
  previewWorkspaceCompletedNormalAttack,
  submitWorkspaceCompletedNormalAttack,
  readWorkspaceCompletedNormalAttackReceipt,
  previewWorkspaceCompletedBonusAttack,
  submitWorkspaceCompletedBonusAttack,
  readWorkspaceCompletedBonusAttackReceipt,
  previewWorkspaceCompletedOpportunityAttack,
  submitWorkspaceCompletedOpportunityAttack,
  readWorkspaceCompletedOpportunityAttackReceipt,
  previewWorkspaceCompletedSeekingStrike,
  submitWorkspaceCompletedSeekingStrike,
  readWorkspaceCompletedSeekingStrikeReceipt,
  submitWorkspaceAttack,
  submitWorkspaceSequenceAttack,
} from "./attack-adapter.js";
import {
  applyTechniqueToHit,
  getUsedAttackSlots,
} from "../actions/combat-actions.js";
import {
  getWorkspaceHost,
} from "./host.js";
import {
  getSessionContext,
  getState,
} from "../state.js";
import {
  MONK_TECHNIQUE_BY_ID,
} from "../../data/monk-techniques.js";
import {
  getEffectiveSelectedTechniqueIds,
} from "../selectors/techniques.js";
import { session, appInstanceId, createId } from "./session-store.js";
import { stepKey } from "./session-helpers.js";
import { getDerivedStats } from "../derived-stats.js";
import { resolveAttackProfileId } from "../combat/attack-profile-eligibility.js";
import { getRelevantFingerprint, getSequence, sequenceCurrentForAttack } from "./command-descriptors.js";
import { canOpenNewSequence } from "./session-queries.js";
import { render, setStep } from "./view.js";
import { parseForm } from "./session-input.js";
import { isPracticedStrikeEligible } from "./strike-choices.js";

export function operationId(intent) {
  session.operationIdsByIntent[intent] ??= createId(`workspace-${intent}`);
  return session.operationIdsByIntent[intent];
}

export function requireOwner() {
  return Boolean(session && session.owner.appInstanceId === appInstanceId &&
    isWorkspaceOwnerCurrent(session.owner));
}

export function requireCurrentOwnerSession() {
  if (!session || session.owner.appInstanceId !== appInstanceId) return false;
  const current = getSessionContext();
  return current.characterId === session.owner.characterId &&
    current.sessionGeneration === session.owner.sessionGeneration;
}

export function refreshWorkspaceOwnerRevision() {
  if (!session) return;
  const current = getSessionContext();
  if (current.characterId === session.owner.characterId &&
      current.sessionGeneration === session.owner.sessionGeneration) {
    session.owner = { ...session.owner, stateRevision: current.stateRevision };
  }
}

export function setError(reason) {
  session.error = ({
    "stale-session": "Сеанс персонажа изменился. Операция не отправлена.",
    "stale-revision": "Состояние персонажа изменилось. Проверьте расчёт и подтвердите его снова.",
    "duplicate-operation": "Этот результат уже был записан.",
  })[reason] ?? reason ?? "Операция не выполнена.";
}

export function stableRequestString(value) {
  if (Array.isArray(value)) return `[${value.map(stableRequestString).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) =>
      `${JSON.stringify(key)}:${stableRequestString(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function runCompletedNormalMutation(capturedSession, request, operationIdValue) {
  const owner = { ...capturedSession.owner };
  const sessionId = capturedSession.workspaceSessionId;
  let result = null;
  let thrown = null;
  capturedSession.submitting = true;
  try {
    result = submitWorkspaceCompletedNormalAttack(owner, request, operationIdValue);
  } catch (error) {
    thrown = error;
  } finally {
    if (session === capturedSession && session.workspaceSessionId === sessionId &&
        isWorkspaceOwnerCurrent(owner)) {
      session.submitting = false;
    }
  }
  if (session !== capturedSession || !isWorkspaceOwnerCurrent(capturedSession.owner)) {
    return { status: "replaced" };
  }
  if (!thrown) return result;
  try {
    if (!isWorkspaceOwnerCurrent(owner) || session !== capturedSession) {
      return { status: "replaced" };
    }
    const receipt = readWorkspaceCompletedNormalAttackReceipt(getState(), operationIdValue);
    if (receipt?.sequence?.id === request.sequenceId &&
        receipt?.attack?.id === request.attackId &&
        stableRequestString(receipt.request) === stableRequestString(request)) {
      return { status: "applied", recovered: true, persistence: { ok: false } };
    }
  } catch {
    return { status: "verification-required", error: thrown };
  }
  return { status: "verification-required", error: thrown };
}

export function runCompletedOpportunityMutation(capturedSession, request, operationIdValue) {
  const owner = { ...capturedSession.owner };
  const sessionId = capturedSession.workspaceSessionId;
  const intent = capturedSession.opportunityIntent;
  let result = null;
  let thrown = null;
  capturedSession.submitting = true;
  try {
    result = submitWorkspaceCompletedOpportunityAttack(owner, request, operationIdValue);
  } catch (error) {
    thrown = error;
  } finally {
    if (session === capturedSession && session.workspaceSessionId === sessionId &&
        capturedSession.opportunityIntent === intent && isWorkspaceOwnerCurrent(owner)) {
      session.submitting = false;
    }
  }
  if (session !== capturedSession || session.workspaceSessionId !== sessionId ||
      capturedSession.opportunityIntent !== intent || !isWorkspaceOwnerCurrent(owner)) {
    return { status: "replaced" };
  }
  if (!thrown) return result;
  try {
    if (!isWorkspaceOwnerCurrent(owner) || session !== capturedSession) {
      return { status: "replaced" };
    }
    const receipt = readWorkspaceCompletedOpportunityAttackReceipt(getState(), operationIdValue);
    if (!receipt?.malformed && receipt?.sequence?.id === request.sequenceId &&
        receipt?.attack?.id === request.attackId &&
        stableRequestString(receipt.request) === stableRequestString(request)) {
      return { status: "applied", recovered: true, persistence: { ok: false } };
    }
  } catch {
    return { status: "verification-required", error: thrown };
  }
  return { status: "verification-required", error: thrown };
}

export function runCompletedBonusMutation(capturedSession, request, operationIdValue) {
  const owner = { ...capturedSession.owner };
  const sessionId = capturedSession.workspaceSessionId;
  const before = previewWorkspaceCompletedBonusAttack(getState(), request);
  if (!before.ok) return { status: "rejected", reason: before.reason };
  const normalizedRequest = before.request;
  let result = null;
  let thrown = null;
  capturedSession.submitting = true;
  try {
    result = submitWorkspaceCompletedBonusAttack(owner, normalizedRequest, operationIdValue);
  } catch (error) {
    thrown = error;
  } finally {
    if (session === capturedSession && session.workspaceSessionId === sessionId &&
        isWorkspaceOwnerCurrent(owner)) {
      session.submitting = false;
    }
  }
  if (session !== capturedSession || !isWorkspaceOwnerCurrent(capturedSession.owner)) {
    return { status: "replaced" };
  }
  if (!thrown) return result;
  try {
    if (!isWorkspaceOwnerCurrent(owner) || session !== capturedSession) {
      return { status: "replaced" };
    }
    const receipt = readWorkspaceCompletedBonusAttackReceipt(getState(), operationIdValue);
    if (receipt?.sequence?.id === normalizedRequest.sequenceId &&
        receipt?.sequence?.kind === normalizedRequest.sequenceKind &&
        receipt?.attack?.id === normalizedRequest.attackId &&
        stableRequestString(receipt.request) === stableRequestString(normalizedRequest)) {
      return { status: "applied", recovered: true, persistence: { ok: false } };
    }
  } catch {
    return { status: "verification-required", error: thrown };
  }
  return { status: "verification-required", error: thrown };
}

export function runCompletedSeekingMutation(capturedSession, request, operationIdValue) {
  const owner = { ...capturedSession.owner };
  const sessionId = capturedSession.workspaceSessionId;
  let before;
  try {
    before = previewWorkspaceCompletedSeekingStrike(getState(), request);
  } catch (error) {
    return { status: "rejected", reason: error?.message ?? "Seeking Strike preview failed." };
  }
  if (!before.ok || before.stage !== "complete") {
    return { status: "rejected", reason: before.reason ?? "Полный результат Seeking Strike не готов." };
  }
  const normalizedRequest = before.request;
  let result = null;
  let thrown = null;
  capturedSession.submitting = true;
  try {
    result = submitWorkspaceCompletedSeekingStrike(owner, normalizedRequest, operationIdValue);
  } catch (error) {
    thrown = error;
  } finally {
    if (session === capturedSession && session.workspaceSessionId === sessionId &&
        isWorkspaceOwnerCurrent(owner)) session.submitting = false;
  }
  if (session !== capturedSession || session.workspaceSessionId !== sessionId ||
      !isWorkspaceOwnerCurrent(owner)) return { status: "replaced" };
  if (!thrown) return result;
  try {
    const receipt = readWorkspaceCompletedSeekingStrikeReceipt(getState(), operationIdValue);
    if (receipt && !receipt.malformed &&
        stableRequestString(receipt.request) === stableRequestString(normalizedRequest)) {
      return { status: "applied", recovered: true, persistence: { ok: false } };
    }
  } catch {
    return { status: "verification-required", error: thrown };
  }
  return { status: "verification-required", error: thrown };
}

export function submitAttack(outcome, button = null) {
  if (!session || session.workspaceType !== "attack" ||
      session.currentStep !== "attack-input" ||
      !["hit", "miss"].includes(outcome) ||
      session.submitting || session.appliedUnsaved || session.readOnly) return;
  if (button && button.dataset.workspaceAttackId !== session.attackId) return;
  const state = getState();
  if (!requireOwner()) {
    setError("stale-session");
    render();
    return;
  }
  const form = getWorkspaceHost()?.querySelector('[data-workspace-form="attack"]');
  if (!form) return;
  const parsed = parseForm(form);
  const previous = session.rawInputsByStep[session.currentStepKey] ?? {};
  const raw = {
    profileId: parsed.profileId ?? previous.profileId ?? resolveAttackProfileId(
      session.sequenceKind ?? "attack-action", getDerivedStats(state).attackProfiles, null, state,
    ),
    rollMode: parsed.rollMode || previous.rollMode || "normal",
    firstD20: parsed.firstD20 ?? previous.firstD20 ?? "",
    secondD20: parsed.secondD20 ?? previous.secondD20 ?? "",
    confirmSeparateAction: session.confirmSeparateAction === true ||
      parsed.confirmSeparateAction === true,
    dmHitResult: parsed.dmHitResult ?? outcome,
    dmExceptionConfirmed: parsed.dmHitResult === "hit" || parsed.dmHitResult === "miss",
  };
  session.rawInputsByStep[session.currentStepKey] = raw;
  session.dirty = true;
  session.error = "";
  const values = {
    profileId: raw.profileId,
    rollMode: raw.rollMode,
    firstD20: raw.firstD20,
    secondD20: raw.secondD20,
    targetArmorClass: "",
    targetLabel: "",
    dmHitResult: outcome,
    confirmSeparateAction: raw.confirmSeparateAction,
  };
  const preview = calculateWorkspaceAttackPreview(state, values);
  if (!preview.ok) {
    setError(preview.reason);
    render();
    return;
  }
  const ordinaryOutcome = preview.naturalMiss ? "miss" : preview.critical ? "hit" : null;
  const currentAttackId = session.attackId;
  let exceptionConfirmed = false;
  if (ordinaryOutcome && ordinaryOutcome !== outcome) {
    if (session.naturalExceptionOutcome !== outcome) {
      session.naturalExceptionOutcome = outcome;
      session.error = "";
      render();
      return;
    }
    exceptionConfirmed = true;
  } else {
    session.naturalExceptionOutcome = null;
  }
  raw.dmExceptionConfirmed = exceptionConfirmed;
  if (session.opportunityIntent) {
    const intent = session.opportunityIntent;
    if (intent.workspaceSessionId !== session.workspaceSessionId ||
        intent.sequenceId !== session.sequenceId || intent.attackId !== currentAttackId ||
        !isWorkspaceOwnerCurrent(intent.owner) || intent.owner.appInstanceId !== appInstanceId) {
      session.readOnly = true;
      setError("Сеанс провоцированной атаки изменился; ввод сохранён, применение недоступно.");
      render();
      return;
    }
    const fingerprint = getRelevantFingerprint(state, intent.sequenceId, true);
    if (fingerprint !== intent.previewFingerprint || session.confirmationRequired) {
      if (fingerprint !== intent.previewFingerprint) {
        intent.previewFingerprint = fingerprint;
        session.relevantPreviewFingerprint = fingerprint;
        session.confirmationRequired = true;
        setError("Профиль или боевой контекст изменился. Проверьте обновлённый расчёт.");
        render();
        return;
      }
      session.confirmationRequired = false;
    }
    const request = {
      sequenceId: intent.sequenceId,
      attackId: intent.attackId,
      battleId: intent.battleId,
      phaseAtOpen: intent.phaseAtOpen,
      ownTurnId: intent.ownTurnId,
      turnMarker: intent.turnMarker,
      expectedUsedSlots: 0,
      parentFeature: "opportunity-attack",
      attack: { ...values, dmHitResult: outcome, dmExceptionConfirmed: raw.dmExceptionConfirmed },
      damageRolls: [],
    };
    const completedPreview = previewWorkspaceCompletedOpportunityAttack(state, request);
    if (!completedPreview.ok) {
      setError(completedPreview.reason);
      render();
      return;
    }
    const normalizedRequest = completedPreview.request;
    const operationIdValue = intent.operationId;
    intent.normalizedRequest = normalizedRequest;
    if (outcome === "hit") {
      session.pendingAttackIntent = {
        operationId: operationIdValue,
        request: normalizedRequest,
        previewFingerprint: fingerprint,
        workspaceSessionId: intent.workspaceSessionId,
        owner: { ...intent.owner },
        opportunity: true,
      };
      session.dirty = true;
      session.selectedDamage = {
        sequence: null,
        attack: {
          id: intent.attackId,
          hitResult: "hit",
          critical: completedPreview.attack.critical,
          profileSnapshot: structuredClone(completedPreview.attack.profile),
        },
      };
      setStep("damage-input", intent.attackId);
      return;
    }
    const result = runCompletedOpportunityMutation(session, normalizedRequest, operationIdValue);
    if (result.status === "replaced") return;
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
    session.pendingAttackIntent = null;
    session.opportunityIntent = null;
    session.selectedDamage = null;
    session.dirty = false;
    session.appliedUnsaved = result.recovered === true
      ? true
      : result.status === "replayed" ? session.appliedUnsaved : result.persistence?.ok === false;
    session.status = "Промах записан. Реакция использована.";
    session.strikeParent = null;
    session.currentStep = "checkpoint";
    session.currentStepKey = stepKey("checkpoint", intent.attackId);
    render();
    return;
  }
  const sequence = getSequence(state);
  if (!sequence && !canOpenNewSequence(state)) {
    session.readOnly = true;
    setError("Сейчас нельзя начать новую обычную атаку вне своего хода.");
    render();
    return;
  }
  if (sequence && !sequenceCurrentForAttack(sequence, state)) {
    setError("Последовательность больше не является текущей. Введённые кости сохранены; новый удар не начат.");
    session.readOnly = true;
    render();
    return;
  }
  const nextFingerprint = getRelevantFingerprint(state, session.sequenceId, !sequence);
  if (nextFingerprint !== session.relevantPreviewFingerprint || session.confirmationRequired) {
    if (nextFingerprint !== session.relevantPreviewFingerprint) {
      session.relevantPreviewFingerprint = nextFingerprint;
      session.confirmationRequired = true;
      session.error = "Профиль или боевой контекст изменился. Проверьте новый расчёт и выберите исход ещё раз.";
      render();
      return;
    }
    session.confirmationRequired = false;
  }
  const submittingSessionId = session.workspaceSessionId;
  const submittingOwner = session.owner;
  const intent = `attack:${currentAttackId}`;
  if (["attack-action", "flurry", "bonus-unarmed"].includes(session.sequenceKind)) {
    const request = {
      sequenceId: session.sequenceId,
      attackId: currentAttackId,
      ...(session.sequenceKind === "attack-action" ? {} : {
        sequenceKind: session.sequenceKind,
        start: session.bonusStart,
      }),
      battleId: state.battleConsole?.current?.id ?? null,
      ownTurnId: state.battleConsole?.current?.phase === "own-turn"
        ? state.battleConsole.current.ownTurnId : null,
      turnMarker: Number(state.ui?.turn?.turnNumber ?? 1),
      expectedUsedSlots: getUsedAttackSlots(getSequence(state)),
      attack: { ...values, dmHitResult: outcome, dmExceptionConfirmed: raw.dmExceptionConfirmed },
      damageRolls: [],
    };
    const bonusSequence = session.sequenceKind === "flurry" ||
      session.sequenceKind === "bonus-unarmed";
    const completedPreview = bonusSequence
      ? previewWorkspaceCompletedBonusAttack(state, request)
      : previewWorkspaceCompletedNormalAttack(state, request);
    if (!completedPreview.ok) {
      setError(completedPreview.reason);
      render();
      return;
    }
    if (outcome === "hit") {
      session.pendingAttackIntent = {
        operationId: operationId(intent),
        request,
        previewFingerprint: nextFingerprint,
        workspaceSessionId: session.workspaceSessionId,
        owner: { ...session.owner },
      };
      session.dirty = true;
      session.selectedDamage = {
        sequence: getSequence(state),
        attack: {
          id: currentAttackId,
          hitResult: "hit",
          critical: completedPreview.attack.critical,
          profileSnapshot: structuredClone(completedPreview.attack.profile),
        },
      };
      setStep("damage-input", currentAttackId);
      return;
    }
    request.damageRolls = [];
    const result = bonusSequence
      ? runCompletedBonusMutation(session, request, operationId(intent))
      : runCompletedNormalMutation(session, request, operationId(intent));
    if (result.status === "replaced" || session?.workspaceSessionId !== submittingSessionId ||
        !isWorkspaceOwnerCurrent(submittingOwner)) return;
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
    session.dirty = false;
    session.firstAttempt = false;
    session.isExistingSequence = true;
    session.pendingAttackIntent = null;
    session.appliedUnsaved = result.recovered === true
      ? true
      : result.status === "replayed"
        ? session.appliedUnsaved
        : result.persistence?.ok === false;
    const savedSequence = getWorkspaceAttackSequence(getState(), session.sequenceId);
    const savedAttack = savedSequence?.resolvedAttacks?.find((entry) => entry.id === currentAttackId);
    session.selectedDamage = null;
    session.capabilities.canContinueSequence = Boolean(savedSequence &&
      savedSequence.status === "open" &&
      getUsedAttackSlots(savedSequence) < savedSequence.maximumAttacks);
    session.capabilities.canRecordAttack = session.capabilities.canContinueSequence;
    session.confirmSeparateAction = false;
    setStep("checkpoint", currentAttackId);
    return;
  }
  session.submitting = true;
  session.deferredReconcile = false;
  const result = session.sequenceKind === "attack-action"
    ? submitWorkspaceAttack(
      session.owner, session.sequenceId, currentAttackId, values, operationId(intent),
    )
    : submitWorkspaceSequenceAttack(
      session.owner, session.sequenceId, currentAttackId, session.sequenceKind, values, operationId(intent),
    );
  session.submitting = false;
  const after = getState();
  if (result.status !== "applied") {
    setError(result.reason);
    render();
    return;
  }
  refreshWorkspaceOwnerRevision();
  session.dirty = false;
  session.naturalExceptionOutcome = null;
  session.firstAttempt = false;
  session.isExistingSequence = true;
  session.appliedUnsaved = result.persistence?.ok === false;
  const sequenceAfter = getWorkspaceAttackSequence(after, session.sequenceId);
  const attack = sequenceAfter?.resolvedAttacks?.find((entry) => entry.id === currentAttackId);
  if (!attack) {
    session.readOnly = true;
    setError("Атака применена, но запись не найдена в текущем состоянии.");
    render();
    return;
  }
  const canContinue = !session.historicalOnly &&
    sequenceCurrentForAttack(sequenceAfter, after) &&
    getUsedAttackSlots(sequenceAfter) < sequenceAfter.maximumAttacks;
  session.capabilities.canContinueSequence = canContinue;
  session.capabilities.canRecordAttack = canContinue;
  session.relevantPreviewFingerprint = getRelevantFingerprint(after, session.sequenceId, false);
  if (attack.hitResult === "hit" && attack.damageStatus === "awaiting-damage") {
    session.selectedDamage = { sequence: sequenceAfter, attack };
    setStep("damage-input", attack.id);
  } else {
    session.selectedDamage = null;
    setStep("checkpoint", attack.id);
    session.capabilities.canRecordDamage = false;
  }
}

export function applyStrikeToCurrentHit() {
  if (!session || session.currentStep !== "strike-input" || session.submitting ||
      session.appliedUnsaved || !requireOwner()) return;
  const parentRef = session.strikeParent;
  const state = getState();
  const parent = parentRef
    ? getCurrentWorkspaceStrikeParent(state, parentRef.sequenceId, parentRef.attackId) : null;
  if (!parent || parent.sequence.id !== session.sequenceId) {
    setError("Попадание больше не является текущим. Техника не применена.");
    render();
    return;
  }
  const form = getWorkspaceHost()?.querySelector('[data-workspace-form="strike"]');
  if (!form) return;
  const values = parseForm(form);
  session.rawInputsByStep[session.currentStepKey] = values;
  session.dirty = true;
  const techniqueId = values.techniqueId;
  const technique = MONK_TECHNIQUE_BY_ID.get(techniqueId);
  if (!technique || !getEffectiveSelectedTechniqueIds(state).has(techniqueId)) {
    setError("Выберите технику, которая сейчас выбрана и доступна.");
    render();
    return;
  }
  if (technique.id === "ll-monk:crippling-strike" &&
      !["blinded", "deafened", "unable-to-speak"].includes(values.effect)) {
    setError("Выберите эффект «Калечащего удара».");
    render();
    return;
  }
  const paymentMode = values.paymentMode || "ki";
  if (!["ki", "practiced"].includes(paymentMode)) {
    setError("Выберите допустимый способ оплаты.");
    render();
    return;
  }
  const battle = state.battleConsole?.current;
  const ownTurn = !battle || battle.phase === "own-turn";
  const runtime = state.monk?.techniqueRuntime ?? {};
  const { sequence, attack } = parent;
  if (paymentMode === "practiced" &&
      (!isPracticedStrikeEligible(technique, attack) || !ownTurn ||
       Number(state.combat?.practiced?.current) < 1 ||
       runtime.practicedUsedThisTurn === true)) {
    setError("Приёмы требуют подходящую технику, свой ход, доступный заряд и безоружное попадание.");
    render();
    return;
  }
  session.submitting = true;
  const result = applyTechniqueToHit(getWorkspaceAttackContext(), sequence.id, attack.id, values.techniqueId, {
    confirmed: true,
    paymentMode,
    ownTurnConfirmed: paymentMode === "practiced" && ownTurn,
    unarmedHitConfirmed: paymentMode === "practiced",
    effect: values.effect || undefined,
  }, operationId(`strike:${attack.id}`));
  session.submitting = false;
  if (result.status !== "applied") {
    setError(result.reason);
    render();
    return;
  }
  refreshWorkspaceOwnerRevision();
  const after = getState();
  const updatedSequence = getWorkspaceAttackSequence(after, sequence.id);
  const updatedAttack = updatedSequence?.resolvedAttacks.find((entry) => entry.id === attack.id);
  if (!updatedAttack?.techniqueApplicationId) {
    session.readOnly = true;
    setError("Техника применена, но её запись не найдена в текущем состоянии.");
    render();
    return;
  }
  const application = (after.monk?.combatAssistant?.pendingApplications ?? [])
    .find((entry) => entry.id === updatedAttack.techniqueApplicationId);
  session.dirty = false;
  session.appliedUnsaved = result.persistence?.ok === false;
  session.error = "";
  session.status = result.persistence?.ok === false
    ? "Техника применена, но не сохранена."
    : `Техника применена · ${application?.paymentAmount ?? "—"} ${application?.paymentKind === "practiced" ? "заряд приёма потрачен" : "ци потрачено"} · результат мастера ожидается.`;
  setStep("checkpoint", attack.id);
}
