import {
  getCurrentWorkspaceStrikeParent,
  findAwaitingWorkspaceDamage,
  buildWorkspaceSeekingParentBasis,
  buildWorkspaceGentlingMechanicsBasis,
} from "./attack-adapter.js";
import {
  getUsedAttackSlots,
} from "../actions/combat-actions.js";
import {
  getEffectiveSelectedTechniqueIds,
} from "../selectors/techniques.js";
import {
  pendingSeeking,
  readSeekingHistory,
} from "../combat/seeking-history.js";
import { session, appInstanceId, createId } from "./session-store.js";
import { stepKey } from "./session-helpers.js";
import { getRelevantFingerprint, getSequence, sequenceCurrentForAttack } from "./command-descriptors.js";
import { canOpenNewSequence } from "./session-queries.js";

export function findInvoker(key) {
  return [...document.querySelectorAll("[data-workspace-invoker]")]
    .find((node) => node.dataset.workspaceInvoker === key && node.isConnected) ?? null;
}

export function rehydrateFromState(state) {
  if (!session) return;
  if (session.workspaceType === "command") return;
  if (session.gentlingRecovery && session.appliedUnsaved) return;
  if (session.opportunityIntent) {
    const intent = session.opportunityIntent;
    const battle = state.battleConsole?.current ?? null;
    const sequences = state.monk?.combatAssistant?.activeSequences ?? [];
    const contextValid = intent.workspaceSessionId === session.workspaceSessionId &&
      intent.sequenceId === session.sequenceId && intent.attackId === session.attackId &&
      intent.owner.characterId === session.owner.characterId &&
      intent.owner.sessionGeneration === session.owner.sessionGeneration &&
      intent.owner.appInstanceId === session.owner.appInstanceId &&
      intent.owner.appInstanceId === appInstanceId &&
      intent.battleId === (battle?.id ?? null) &&
      intent.phaseAtOpen === (battle?.phase ?? "waiting") &&
      intent.ownTurnId === (battle?.phase === "own-turn" ? battle.ownTurnId : null) &&
      intent.turnMarker === Number(state.ui?.turn?.turnNumber ?? 1);
    if (!contextValid || state.ui?.turn?.reactionUsed === true ||
        sequences.some((entry) => entry.id === intent.sequenceId)) {
      session.readOnly = true;
      session.capabilities.canRecordAttack = false;
      session.error = "Окно реакции или идентификаторы изменились. Ввод сохранён; отправка заблокирована.";
      return;
    }
    if (battle && !["waiting", "own-turn"].includes(battle.phase)) {
      session.readOnly = true;
      session.capabilities.canRecordAttack = false;
      session.error = "Реакция недоступна в приостановленной сцене. Ввод сохранён.";
      return;
    }
    session.currentStepKey = stepKey(session.currentStep, intent.attackId);
    session.rawInputsByStep[session.currentStepKey] ??= {};
    const fingerprint = getRelevantFingerprint(state, intent.sequenceId, true);
    if (fingerprint !== intent.previewFingerprint) {
      intent.previewFingerprint = fingerprint;
      session.relevantPreviewFingerprint = fingerprint;
      session.confirmationRequired = true;
    }
    return;
  }
  if (session.gentlingIntent) {
    const intent = session.gentlingIntent;
    if (intent.workspaceSessionId !== session.workspaceSessionId ||
        intent.owner.characterId !== session.owner.characterId ||
        intent.owner.sessionGeneration !== session.owner.sessionGeneration) {
      session.readOnly = true;
      session.gentlingStale = true;
      session.error = "Сеанс Gentling Touch изменился. Черновик сохранён, применение недоступно.";
      return;
    }
    if (session.gentlingVerificationRequired) return;
    const sequences = state.monk?.combatAssistant?.activeSequences ?? [];
    const matches = sequences.filter((entry) => entry.id === intent.sequenceId);
    const sequence = matches[0] ?? null;
    const battle = state.battleConsole?.current ?? null;
    const slots = sequence ? getUsedAttackSlots(sequence) : 0;
    const valid = matches.length <= 1 &&
      intent.expectedSequenceExists === Boolean(sequence) &&
      (!sequence || sequence.kind === "attack-action" && sequence.status === "open" &&
        Number(sequence.turnMarker) === intent.turnMarker &&
        sequence.battleId === intent.battleId &&
        sequence.ownTurnId === intent.ownTurnId &&
        slots === intent.expectedUsedSlots &&
        slots < sequence.maximumAttacks &&
        intent.slotNumber === slots + 1) &&
      (sequence || !sequences.some((entry) => entry.status === "open" &&
        !["flurry", "bonus-unarmed"].includes(entry.kind))) &&
      getEffectiveSelectedTechniqueIds(state).has("ll-monk:gentling-touch") &&
      (battle?.phase ?? "waiting") === intent.phaseAtOpen &&
      (battle?.id ?? null) === intent.battleId &&
      (battle?.phase === "own-turn" ? battle.ownTurnId : null) === intent.ownTurnId &&
      Number(state.ui?.turn?.turnNumber ?? 1) === intent.turnMarker &&
      buildWorkspaceGentlingMechanicsBasis(state, sequence) ===
        intent.expectedMechanicsBasis;
    if (!valid) {
      session.readOnly = true;
      session.gentlingStale = true;
      session.error = "Контекст или параметры Gentling Touch изменились. Ввод сохранён; начните новый черновик.";
      return;
    }
    if (session.gentlingStale) return;
    session.readOnly = false;
    session.currentStepKey = intent.draftKey;
    session.rawInputsByStep[intent.draftKey] ??= {
      extraKi: "0", targetHp: "", sum: "",
    };
    const ki = Number(state.combat?.ki?.current ?? 0);
    session.error = ki < 1
      ? "Недостаточно ци; ввод сохранён и станет доступен после восстановления ресурса."
      : "";
    if (session.currentStep === "gentling-input") return;
  }
  if (session.currentStep === "attack-input") {
    const battle = state.battleConsole?.current ?? null;
    const contextExpired = session.turnMarker !== Number(state.ui?.turn?.turnNumber ?? 1) ||
      session.battleContext.battleId !== (battle?.id ?? null) ||
      session.battleContext.ownTurnId !== (battle?.ownTurnId ?? null);
    if (contextExpired) {
      session.readOnly = true;
      session.capabilities.canRecordAttack = false;
      session.capabilities.canContinueSequence = false;
      session.status = "Ход завершён. Старый ввод сохранён для просмотра и не может стать новой атакой.";
      session.error = session.status;
      return;
    }
  }
  let sequence = getSequence(state);
  if (!sequence && session.attackId) {
    sequence = (state.monk?.combatAssistant?.activeSequences ?? []).find((candidate) =>
      candidate.resolvedAttacks?.some((entry) => entry.id === session.attackId)) ?? null;
    if (sequence) {
      session.sequenceId = sequence.id;
    }
  }
  if (!sequence) {
    if (!session.isExistingSequence && session.currentStep === "attack-input") {
      const currentFingerprint = getRelevantFingerprint(state, session.sequenceId, true);
      if (currentFingerprint !== session.relevantPreviewFingerprint) {
        session.confirmationRequired = true;
        session.relevantPreviewFingerprint = currentFingerprint;
      }
      session.rawInputsByStep[session.currentStepKey] ??= {};
      if (!canOpenNewSequence(state)) {
        session.readOnly = true;
        session.capabilities.canRecordAttack = false;
        session.capabilities.canContinueSequence = false;
        session.error = "Боевой контекст изменился. Введённые кости сохранены, но новый удар не начат.";
      }
      return;
    }
    session.readOnly = true;
    session.error = "Последовательность больше не найдена; новая атака не создаётся автоматически.";
    session.currentStep = "summary";
    session.currentStepKey = stepKey("summary", session.attackId);
    return;
  }
  const targetAttack = sequence.resolvedAttacks.find((entry) => entry.id === session.attackId);
  if (session.seekingIntent) {
    let history;
    try {
      history = targetAttack && readSeekingHistory(targetAttack, {
        actionId: sequence.id, attackId: targetAttack.id,
      });
    } catch {
      session.readOnly = true;
      session.error = "История Seeking Strike противоречива; применение заблокировано.";
      return;
    }
    const basis = targetAttack
      ? buildWorkspaceSeekingParentBasis(sequence, targetAttack, history)
      : null;
    if (!targetAttack || basis !== session.seekingIntent.expectedParentBasis ||
        session.seekingIntent.workspaceSessionId !== session.workspaceSessionId ||
        session.seekingIntent.owner.characterId !== session.owner.characterId ||
        session.seekingIntent.owner.sessionGeneration !== session.owner.sessionGeneration) {
      session.readOnly = true;
      session.error = "Исходный промах или контекст изменился. Черновик сохранён, но не будет применён.";
    }
    return;
  }
  if (session.pendingSeekingIntent) {
    if (session.pendingSeekingIntent.workspaceSessionId !== session.workspaceSessionId) {
      session.readOnly = true;
      session.error = "Контекст Seeking Strike изменился. Урон не применён.";
    }
    return;
  }
  if (session.currentStep === "seeking-input") {
    let amendment = null;
    try {
      const history = readSeekingHistory(targetAttack, {
        actionId: sequence.id,
        attackId: targetAttack?.id,
      });
      amendment = history.find((entry) =>
        entry.paidOperationId === session.seekingTask?.amendmentId) ??
        (!session.seekingTask ? pendingSeeking(history) : null);
    } catch {
      session.readOnly = true;
      session.error = "История Seeking Strike противоречива. Запись сохранена; новое применение заблокировано.";
      return;
    }
    if (amendment?.status !== "awaiting-replacement") {
      session.readOnly = true;
      session.error = "Оплаченная замена уже разрешена или недоступна.";
      return;
    }
    session.seekingTask ??= {
      actionId: sequence.id,
      attackId: targetAttack.id,
      amendmentId: amendment.paidOperationId,
    };
    session.readOnly = false;
    session.selectedDamage = null;
    session.currentStepKey = stepKey("seeking-input",
      `${targetAttack.id}:${amendment.paidOperationId}`);
    session.rawInputsByStep[session.currentStepKey] ??= {};
    return;
  }
  if (targetAttack?.damageStatus === "awaiting-damage") {
    session.selectedDamage = { sequence, attack: targetAttack };
    session.currentStep = "damage-input";
    session.currentStepKey = stepKey("damage-input", targetAttack.id);
    session.capabilities.canRecordDamage = true;
    return;
  }
  const pending = findAwaitingWorkspaceDamage(state, { sequenceId: sequence.id });
  if (pending) {
    session.selectedDamage = pending;
    session.attackId = pending.attack.id;
    session.currentStep = "damage-input";
    session.currentStepKey = stepKey("damage-input", pending.attack.id);
    session.capabilities.canRecordDamage = true;
    return;
  }
  const resolvedAttack = sequence.resolvedAttacks.find((entry) => entry.id === session.attackId);
  if (resolvedAttack && ["checkpoint", "strike-input"].includes(session.currentStep) &&
      resolvedAttack.damageStatus !== "awaiting-damage") {
    session.selectedDamage = null;
    const currentSequence = sequenceCurrentForAttack(sequence, state);
    const canContinue = !session.historicalOnly && currentSequence &&
      getUsedAttackSlots(sequence) < sequence.maximumAttacks;
    session.capabilities.canContinueSequence = canContinue;
    session.capabilities.canRecordAttack = canContinue;
    session.strikeParent = resolvedAttack.hitResult === "hit" &&
      ["recorded", "recorded-outside-app"].includes(resolvedAttack.damageStatus)
      ? { sequenceId: sequence.id, attackId: resolvedAttack.id }
      : null;
    if (session.currentStep === "strike-input" && !session.strikeParent) {
      session.currentStep = "summary";
      session.currentStepKey = stepKey("summary", resolvedAttack.id);
      session.readOnly = true;
    }
    return;
  }
  session.selectedDamage = null;
  const currentSequence = sequenceCurrentForAttack(sequence, state);
  const canContinue = !session.historicalOnly && currentSequence &&
    getUsedAttackSlots(sequence) < sequence.maximumAttacks;
  session.capabilities.canContinueSequence = canContinue;
  session.capabilities.canRecordAttack = canContinue;
  if (sequence.status === "open" && canContinue) {
    const existingDraftIsValid = session.currentStep === "attack-input" &&
      !sequence.resolvedAttacks.some((entry) => entry.id === session.attackId);
    if (!existingDraftIsValid) session.attackId = createId("sara-attack");
    session.currentStep = "attack-input";
    session.currentStepKey = stepKey("attack-input", session.attackId);
    session.rawInputsByStep[session.currentStepKey] ??= {};
  } else {
    session.currentStep = "summary";
    session.currentStepKey = stepKey("summary", session.attackId);
    session.readOnly = true;
    if (!currentSequence) {
      session.status = "Ход или боевая сцена изменились. Оставшиеся атаки не продолжены.";
    }
  }
  const currentFingerprint = getRelevantFingerprint(
    state, session.sequenceId, getUsedAttackSlots(sequence) === 0,
  );
  if (session.currentStep === "attack-input" &&
      currentFingerprint !== session.relevantPreviewFingerprint) {
    session.confirmationRequired = true;
    session.relevantPreviewFingerprint = currentFingerprint;
  }
}
