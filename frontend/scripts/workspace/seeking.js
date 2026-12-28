import {
  getWorkspaceAttackSequence,
  getCurrentWorkspaceStrikeParent,
  isWorkspaceOwnerCurrent,
  buildWorkspaceSeekingParentBasis,
  previewWorkspaceCompletedSeekingStrike,
} from "./attack-adapter.js";
import {
  getUsedAttackSlots,
  resolveSeekingStrike,
} from "../actions/combat-actions.js";
import {
  getWorkspaceHost,
} from "./host.js";
import {
  getSessionContext,
  getState,
} from "../state.js";
import {
  getEffectiveSelectedTechniqueIds,
} from "../selectors/techniques.js";
import {
  readSeekingHistory,
} from "../combat/seeking-history.js";
import { session, createId } from "./session-store.js";
import { stepKey } from "./session-helpers.js";
import { getSequence } from "./command-descriptors.js";
import { render } from "./view.js";
import { parseForm } from "./session-input.js";
import { refreshWorkspaceOwnerRevision, requireCurrentOwnerSession, runCompletedSeekingMutation, setError } from "./attack-submit.js";

export function beginSeekingStrikeRoute(button = null) {
  if (!session || session.workspaceType !== "attack" ||
      session.currentStep !== "checkpoint" || session.submitting ||
      session.appliedUnsaved || session.historicalOnly || !requireCurrentOwnerSession()) return;
  const attack = getSequence()?.resolvedAttacks?.find((entry) => entry.id === session.attackId);
  if (!attack || attack.hitResult !== "miss") return;
  let history;
  try {
    history = readSeekingHistory(attack, {
      actionId: session.sequenceId,
      attackId: attack.id,
    });
  } catch (error) {
    setError("История Seeking Strike противоречива. Запись сохранена; новое применение заблокировано.");
    render();
    return;
  }
  const sequence = getSequence();
  const basisKey = buildWorkspaceSeekingParentBasis(sequence, attack, history);
  if (button?.dataset.seekingBasis &&
      button.dataset.seekingBasis !== encodeURIComponent(basisKey)) {
    setError("Результат атаки изменился. Обновите панель перед новым применением.");
    render();
    return;
  }
  const state = getState();
  const battle = state.battleConsole?.current;
  const reactionParent = sequence?.kind === "reaction-unarmed";
  const windowCurrent = Boolean(sequence &&
    ["open", "complete"].includes(sequence.status) &&
    Number(sequence.turnMarker) === Number(state.ui?.turn?.turnNumber ?? 1) &&
    (reactionParent
      ? Boolean(battle && ["waiting", "own-turn"].includes(battle.phase) &&
        battle.id === sequence.battleId &&
        (!sequence.ownTurnId || sequence.ownTurnId === battle.ownTurnId) &&
        state.ui?.turn?.reactionUsed === true)
      : ["attack-action", "flurry", "bonus-unarmed"].includes(sequence.kind) &&
        (!battle ? !sequence.battleId : battle.phase === "own-turn" &&
          battle.id === sequence.battleId &&
          (!sequence.ownTurnId || sequence.ownTurnId === battle.ownTurnId))));
  if (!getEffectiveSelectedTechniqueIds(state).has("ll-monk:seeking-strike") ||
      !(attack.profileId === "unarmed" || attack.profileSnapshot?.martialArtsEligible === true) ||
      !Number.isInteger(Number(state.combat?.ki?.current)) ||
      Number(state.combat.ki.current) < 1 || !windowCurrent) {
    setError("Seeking Strike сейчас недоступен: проверьте технику, промах, ресурс и контекст.");
    render();
    return;
  }
  const oldIntent = session.seekingIntent;
  const intent = oldIntent?.actionId === session.sequenceId &&
      oldIntent.attackId === attack.id && oldIntent.expectedParentBasis === basisKey
    ? oldIntent
    : (session.seekingIntent = {
      invocationId: createId("seeking-invocation"),
      operationId: null,
      actionId: session.sequenceId,
      attackId: attack.id,
      expectedParentBasis: basisKey,
      battleId: getState().battleConsole?.current?.id ?? null,
      phaseAtOpen: getState().battleConsole?.current?.phase ?? "waiting",
      ownTurnId: getState().battleConsole?.current?.phase === "own-turn"
        ? getState().battleConsole.current.ownTurnId : null,
      turnMarker: Number(getState().ui?.turn?.turnNumber ?? 1),
      workspaceSessionId: session.workspaceSessionId,
      owner: { ...session.owner },
      returnStep: "checkpoint",
      returnAttackId: attack.id,
    });
  const currentOwner = getSessionContext();
  if (currentOwner.characterId !== session.owner.characterId ||
      currentOwner.sessionGeneration !== session.owner.sessionGeneration) {
    setError("Сеанс персонажа изменился. Операция не отправлена.");
    render();
    return;
  }
  session.owner = { ...session.owner, stateRevision: currentOwner.stateRevision };
  const key = stepKey("seeking-input", `${attack.id}:${intent.invocationId}`);
  session.rawInputsByStep[key] ??= {};
  session.seekingLegacyTask = null;
  session.seekingOriginalRollMode = attack.rollMode;
  session.error = "";
  session.status = "";
  session.appliedUnsaved = false;
  session.readOnly = false;
  session.dirty = false;
  session.currentStep = "seeking-input";
  session.currentStepKey = key;
  render();
}

function makeCompletedSeekingRequest(intent, values, damageRolls = []) {
  return {
    actionId: intent.actionId,
    attackId: intent.attackId,
    invocationId: intent.invocationId,
    battleId: intent.battleId,
    phaseAtOpen: intent.phaseAtOpen,
    ownTurnId: intent.ownTurnId,
    turnMarker: intent.turnMarker,
    expectedParentBasis: intent.expectedParentBasis,
    replacement: {
      rollMode: values.rollMode ?? session.seekingOriginalRollMode ?? "normal",
      firstD20: values.firstD20,
      secondD20: values.secondD20,
      targetArmorClass: values.targetArmorClass,
      dmHitResult: values.dmHitResult,
      dmExceptionConfirmed: values.dmHitResult === "hit" || values.dmHitResult === "miss",
    },
    damageRolls,
  };
}

function applyCompletedSeekingResult(taskSession, result, request, intent) {
  if (result.status === "replaced" || session !== taskSession ||
      session.workspaceSessionId !== intent.workspaceSessionId ||
      !isWorkspaceOwnerCurrent(intent.owner)) return;
  if (result.status === "verification-required") {
    session.readOnly = true;
    session.operationVerificationRequired = true;
    setError("Не удалось подтвердить замену Seeking Strike. Повтор заблокирован; проверьте запись и сохраните состояние.");
    render();
    return;
  }
  if (result.status !== "applied" && result.status !== "replayed") {
    setError(result.reason);
    render();
    return;
  }
  refreshWorkspaceOwnerRevision();
  const updatedSequence = getWorkspaceAttackSequence(getState(), request.actionId);
  const updatedAttack = updatedSequence?.resolvedAttacks?.find((entry) =>
    entry.id === request.attackId);
  if (!updatedAttack) {
    session.readOnly = true;
    setError("Результат Seeking Strike применён, но исходная атака не найдена.");
    render();
    return;
  }
  session.seekingIntent = null;
  session.pendingSeekingIntent = null;
  session.seekingTask = null;
  session.seekingLegacyTask = null;
  session.dirty = false;
  session.appliedUnsaved = result.recovered === true
    ? true
    : result.status === "replayed"
      ? session.appliedUnsaved
      : result.persistence?.ok === false;
  session.selectedDamage = null;
  session.strikeParent = updatedAttack.hitResult === "hit" &&
      getCurrentWorkspaceStrikeParent(getState(), updatedSequence.id, updatedAttack.id)
    ? { sequenceId: updatedSequence.id, attackId: updatedAttack.id } : null;
  session.capabilities.canContinueSequence = !updatedAttack.historicalResolution &&
    updatedSequence.status === "open" &&
    getUsedAttackSlots(updatedSequence) < updatedSequence.maximumAttacks;
  session.capabilities.canRecordAttack = session.capabilities.canContinueSequence;
  session.capabilities.canRecordDamage = false;
  session.status = "Искомая техника заменила результат записи.";
  session.currentStep = "checkpoint";
  session.currentStepKey = stepKey("checkpoint", updatedAttack.id);
  session.attackId = updatedAttack.id;
  render();
}

export function submitCompletedSeeking(intent, request) {
  const taskSession = session;
  if (!taskSession || taskSession.workspaceSessionId !== intent.workspaceSessionId ||
      !isWorkspaceOwnerCurrent(intent.owner)) return;
  const result = runCompletedSeekingMutation(taskSession, request, intent.invocationId);
  applyCompletedSeekingResult(taskSession, result, request, intent);
}

export function submitSeekingStrike() {
  if (!session || session.currentStep !== "seeking-input" ||
      session.submitting || session.appliedUnsaved || session.readOnly ||
      !requireCurrentOwnerSession()) return;
  const form = getWorkspaceHost()?.querySelector('[data-workspace-form="seeking"]');
  if (!form) return;
  if (!form.checkValidity()) {
    form.reportValidity?.();
    return;
  }
  const values = parseForm(form);
  session.rawInputsByStep[session.currentStepKey] = values;
  session.dirty = true;
  if (session.seekingIntent) {
    const intent = session.seekingIntent;
    if (intent.workspaceSessionId !== session.workspaceSessionId ||
        intent.actionId !== session.sequenceId || intent.attackId !== session.attackId ||
        !isWorkspaceOwnerCurrent(intent.owner)) {
      session.readOnly = true;
      setError("Контекст Seeking Strike изменился; повторный ввод не применён.");
      render();
      return;
    }
    const request = makeCompletedSeekingRequest(intent, values);
    let preview;
    try {
      preview = previewWorkspaceCompletedSeekingStrike(getState(), request);
    } catch (error) {
      setError(error?.message ?? "Seeking Strike preview failed.");
      render();
      return;
    }
    if (!preview.ok) {
      setError(preview.reason);
      render();
      return;
    }
    intent.operationId = intent.invocationId;
    if (preview.stage === "damage") {
      session.pendingSeekingIntent = { ...intent, request: preview.request };
      const parentAttack = getSequence()?.resolvedAttacks?.find((entry) =>
        entry.id === intent.attackId);
      session.selectedDamage = {
        sequence: getSequence(),
        attack: {
          ...parentAttack,
          rawD20Rolls: preview.replacement.rawD20Rolls,
          rollMode: preview.replacement.rollMode,
          chosenD20: preview.replacement.chosenD20,
          attackTotal: preview.replacement.attackTotal,
          attackBonusSnapshot: preview.replacement.attackBonusSnapshot,
          hitResult: preview.replacement.hitResult,
          critical: preview.replacement.critical,
          hitResolutionSource: preview.replacement.hitResolutionSource,
          profileSnapshot: parentAttack?.profileSnapshot,
        },
      };
      const key = stepKey("damage-input", `${intent.attackId}:${intent.invocationId}`);
      session.rawInputsByStep[key] ??= {};
      session.currentStep = "damage-input";
      session.currentStepKey = key;
      render();
      return;
    }
    submitCompletedSeeking(intent, preview.request);
    return;
  }
  const task = session.seekingLegacyTask ?? session.seekingTask;
  const attack = getSequence()?.resolvedAttacks?.find((entry) => entry.id === task?.attackId);
  let amendment;
  try {
    amendment = attack && readSeekingHistory(attack, {
      actionId: task.actionId,
      attackId: task.attackId,
    }).find((entry) => entry.paidOperationId === task.amendmentId);
  } catch {
    amendment = null;
  }
  if (!amendment || amendment.status !== "awaiting-replacement" ||
      task.actionId !== session.sequenceId || task.attackId !== session.attackId) {
    setError("Оплаченная замена не найдена в сохранённой атаке.");
    render();
    return;
  }
  const currentOwner = getSessionContext();
  if (currentOwner.characterId !== session.owner.characterId ||
      currentOwner.sessionGeneration !== session.owner.sessionGeneration) {
    setError("Сеанс персонажа изменился. Операция не отправлена.");
    render();
    return;
  }
  session.owner = { ...session.owner, stateRevision: currentOwner.stateRevision };
  const taskSession = session;
  const taskIdentity = `${task.actionId}:${task.attackId}:${task.amendmentId}`;
  session.submitting = true;
  let result;
  let caughtUnexpectedError = false;
  try {
    result = resolveSeekingStrike(session.owner, session.sequenceId, session.attackId,
      { ...values, amendmentId: task.amendmentId },
      `seeking-result:${task.amendmentId}`);
  } catch (error) {
    caughtUnexpectedError = true;
    console.error("Seeking Strike submit failed unexpectedly", error);
    if (session === taskSession) {
      const currentAttack = getWorkspaceAttackSequence(getState(), task.actionId)
        ?.resolvedAttacks?.find((entry) => entry.id === task.attackId);
      let verification = "not-applied";
      try {
        verification = currentAttack && readSeekingHistory(currentAttack, {
          actionId: task.actionId, attackId: task.attackId,
        }).find((entry) => entry.paidOperationId === task.amendmentId)
          ?.status === "resolved" ? "applied" : "not-applied";
      } catch (verificationError) {
        console.error("Could not verify Seeking result after handler failure", verificationError);
        verification = "unknown";
      }
      session.appliedUnsaved = verification !== "not-applied";
      setError(verification === "applied"
        ? "Замена записана, но обработка завершилась с ошибкой. Сохраните результат."
        : verification === "unknown"
          ? "Исход замены не подтверждён из-за ошибки проверки. Повтор заблокирован; проверьте запись и сохраните состояние."
          : "Не удалось выполнить замену; исходная оплаченная задача сохранена.");
    }
    return;
  } finally {
    if (session === taskSession &&
        `${taskSession.seekingTask?.actionId}:${taskSession.seekingTask?.attackId}:${taskSession.seekingTask?.amendmentId}` === taskIdentity) {
      session.submitting = false;
      if (caughtUnexpectedError) render();
    }
  }
  if (session !== taskSession) return;
  if (result.status !== "applied") {
    setError(result.reason);
    render();
    return;
  }
  refreshWorkspaceOwnerRevision();
  const after = getState();
  const updatedSequence = getWorkspaceAttackSequence(after, session.sequenceId);
  const updatedAttack = updatedSequence?.resolvedAttacks?.find((entry) => entry.id === session.attackId);
  if (!updatedAttack) {
    setError("Результат Seeking Strike применён, но атака не найдена.");
    session.readOnly = true;
    render();
    return;
  }
  session.dirty = false;
  if (result.replayed !== true) {
    session.appliedUnsaved = result.persistence?.ok === false;
  }
  session.selectedDamage = updatedAttack.damageStatus === "awaiting-damage"
    ? { sequence: updatedSequence, attack: updatedAttack } : null;
  session.currentStep = updatedAttack.damageStatus === "awaiting-damage"
    ? "damage-input" : "checkpoint";
  session.currentStepKey = stepKey(session.currentStep, updatedAttack.id);
  session.capabilities.canRecordDamage = updatedAttack.damageStatus === "awaiting-damage";
  session.capabilities.canContinueSequence = !updatedAttack.historicalResolution &&
    getUsedAttackSlots(updatedSequence) < updatedSequence.maximumAttacks;
  render();
}
