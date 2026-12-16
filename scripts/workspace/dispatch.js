import {
  buildRestReplacementCommandId,
} from "./rest-command.js";
import {
  getCurrentWorkspaceStrikeParent,
  findAwaitingWorkspaceDamage,
  getWorkspaceAttackContext,
  getNormalAttackFingerprint,
  isWorkspaceOwnerCurrent,
  abandonWorkspaceSequence,
} from "./attack-adapter.js";
import {
  declineDeflectMissileReturn,
} from "../actions/monk.js";
import {
  getUsedAttackSlots,
  previewIncomingReplyAttack,
  previewIncomingReply,
} from "../actions/combat-actions.js";
import {
  createIncomingEventDraft,
  incomingContextIsCurrent,
} from "../battle/incoming-event-draft.js";
import {
  renderIncomingCatchControls,
  renderIncomingReplyDamageControls,
  renderIncomingReplyHitControls,
  renderIncomingPreview,
  renderIncomingSaveFooter,
} from "../render/render-incoming-workspace.js";
import {
  getSaraRollBreakdown,
} from "../rolls/providers/sara-roll-breakdown.js";
import {
  createSavingThrowDraft,
  projectSavingThrow,
} from "../rolls/saving-throw-flow.js";
import {
  closeWorkspaceHost,
  focusWorkspaceHeading,
  getWorkspaceHost,
  initWorkspaceHost,
  openWorkspaceHost,
  updateWorkspaceFooter,
} from "./host.js";
import {
  renderCommandWorkspace,
  renderWorkspaceConsequencePreview,
  renderWorkspaceRollPreview,
  renderWorkspacePotionPreview,
  renderWorkspaceExternalHealingPreview,
  renderWorkspaceCurrencyPreview,
  renderWorkspaceHitDiePreview,
  updateRestReplacementSubchoices,
} from "../render/render-command-workspace.js";
import {
  renderAttackWorkspace,
  updateWorkspaceGentlingProjection,
  renderWorkspaceAttackPreview,
  renderWorkspaceDamagePreview,
} from "../render/render-attack-workspace.js";
import {
  getSessionContext,
  isCurrentSession,
  retryPersistedState,
  getState,
  updateSessionState,
} from "../state.js";
import {
  declineSaraRestReplacement,
  finishSaraShortRest,
} from "../actions/sara-functional.js";
import {
  getEffectiveSelectedTechniqueIds,
} from "../selectors/techniques.js";
import { session, suspendedSessions, appInstanceId, createId, setSession } from "./session-store.js";
import { stepKey, suspendCurrentSession } from "./session-helpers.js";
import { getCommandDescriptor, getRelevantFingerprint, getSequence, sequenceCurrentForAttack } from "./command-descriptors.js";
import { canOpenNewSequence, findSequenceAndDamage } from "./session-queries.js";
import { requestEndBattle } from "./end-battle.js";
import { hasUsableStrike } from "./strike-choices.js";
import { captureIncomingOperation, incomingOperationIsCurrent, incomingReceiptEvidence, incomingRequestForDraft, syncIncomingPreviewFingerprint, syncSaveCompatibility } from "./incoming-support.js";
import { findInvoker, rehydrateFromState } from "./rehydrate.js";
import { clearAttackInputFeedback, render, restoreParentSession, setStep } from "./view.js";
import { getStepDraft, invalidateSaveDecision } from "./session-input.js";
import { ABILITY_KEYS, SKILL_ID_META } from "../rules/core.js";
import { applyStrikeToCurrentHit, operationId, refreshWorkspaceOwnerRevision, requireOwner, setError, submitAttack } from "./attack-submit.js";
import { applyRollAmendment, submitRollConsequence, submitRollFollowup, submitRollOutcome } from "./roll-submit.js";
import { declineMissileReturn, finishCurrentSession, openMissileReturnForm, startDeflectCounter, submitCommand, submitMissileReturn } from "./command-submit.js";
import { beginSeekingStrikeRoute, submitSeekingStrike } from "./seeking.js";
import { markDamageOutside, submitDamage } from "./attack-damage.js";
import { beginGentlingTouchRoute, cancelGentlingDraft, continueAfterGentlingPersistence, submitGentlingTouch } from "./gentling.js";
import { commitIncomingReplyRequest, commitIncomingRequest } from "./incoming-commit.js";
import { getDefaultStrikePaymentMode } from "./technique-payment.js";
import { MONK_TECHNIQUE_BY_ID } from "../../data/monk-techniques.js";

const CONCENTRATION_CLEAR_ERRORS = {
  "stale-session": "Сеанс персонажа изменился. Концентрация не снята.",
  "stale-revision": "Состояние персонажа изменилось. Повторите действие.",
  "duplicate-operation": "Действие уже выполнено.",
};

function handleIncomingAction(action, button) {
  const active = session;
  const draft = active.incomingDraft;
  const state = getState();
  if (!draft || active.workspaceType !== "incoming") return false;
  if (active.submitting || draft.stage === "verification" &&
      !["incoming-verify"].includes(action)) return true;
  if (!action.startsWith("incoming-ebb")) draft.error = "";
  if (action === "incoming-concentration-held") {
    draft.concentrationDismissed = true;
    render();
    return true;
  }
  if (action === "incoming-concentration-clear") {
    const cleared = updateSessionState(getSessionContext(), (next) => {
      if (next.combat) next.combat.concentration = "";
      return next;
    });
    if (["applied", "unchanged"].includes(cleared.status)) draft.concentrationDismissed = true;
    else draft.error = CONCENTRATION_CLEAR_ERRORS[cleared.reason] ??
      "Не удалось снять концентрацию.";
    render();
    return true;
  }
  if (action === "incoming-concentration-roll") {
    if (draft.stage === "verification" || active.appliedUnsaved) return true;
    handleIncomingAction("incoming-close");
    if (session === active) {
      render();
      return true;
    }
    openSaraSavingThrow(null, { ability: "constitution", source: "other" });
    return true;
  }
  if (action === "incoming-cancel" || action === "incoming-reply-cancel") {
    if (["reply-input", "reply-damage"].includes(draft.stage)) {
      draft.stage = draft.replyDraft?.replyKind === "ebb-unarmed"
        ? "miss-response" : "result";
      draft.error = "";
      render();
      return true;
    }
    if (draft.appliedReceipt || draft.stage === "verification" || active.appliedUnsaved) return true;
    setSession(null);
    if (!restoreParentSession({ validateBattleContext: true })) {
      closeWorkspaceHost({ restoreFocus: false });
      document.dispatchEvent(new CustomEvent("action-workspace-visibility-changed"));
    }
    return true;
  }
  if (action === "incoming-close") {
    if (draft.stage === "verification" || active.appliedUnsaved) return true;
    const token = getState().monk?.techniqueRuntime?.deflectContinuation;
    if (token?.kind === "missile-return" && token.consumed !== true &&
        draft.appliedReceipt?.id === token.id) {
      const declined = declineDeflectMissileReturn(getSessionContext(), token.id);
      if (declined.status !== "applied" && declined.status !== "replayed") {
        draft.error = declined.reason ?? "Не удалось закрыть продолжение возврата снаряда.";
        render();
        return true;
      }
    }

    finishCurrentSession({ validateBattleContext: true });
    return true;
  }
  if (action === "incoming-back") {
    if (draft.appliedReceipt) return true;
    const previous = {
      source: "source",
      damage: ["melee", "projectile", "melee-spell", "ranged-spell"].includes(draft.source) ? "source"
        : draft.source === "spell" ? "spell-choice" : "source",
      outcome: "source",
      "miss-response": "source",
      deflect: "damage",
      "spell-choice": "source",
      "save-input": "spell-choice",
      "save-consequence": "save-input",
      "reply-damage": "reply-input",
      "reply-input": draft.replyDraft?.replyKind === "ebb-unarmed"
        ? "miss-response" : "result",
    }[draft.stage];
    if (previous) draft.stage = previous;
    if (!action.startsWith("incoming-ebb")) draft.error = "";
    render();
    return true;
  }
  if (action === "incoming-retry-save") {
    if (draft.stage !== "save-recovery" || !draft.pendingOperationId ||
        !draft.pendingNormalizedRequest) return true;
    const captured = captureIncomingOperation(active, draft);
    if (!incomingOperationIsCurrent(captured)) return true;
    let evidence;
    try {
      evidence = incomingReceiptEvidence(
        getState(), draft.pendingOperationId, draft.pendingNormalizedRequest,
      );
    } catch (error) {
      if (!incomingOperationIsCurrent(captured)) return true;
      draft.error = error instanceof Error ? error.message : String(error);
      if (incomingOperationIsCurrent(captured)) render();
      return true;
    }
    if (!incomingOperationIsCurrent(captured)) return true;
    if (evidence.status !== "applied") {
      draft.stage = "verification";
      draft.error = evidence.reason ?? "Не удалось подтвердить receipt применённой операции.";
      if (incomingOperationIsCurrent(captured)) render();
      return true;
    }
    draft.appliedReceipt = evidence.receipt;
    active.submitting = true;
    try {
      const saved = retryPersistedState();
      if (!incomingOperationIsCurrent(captured)) return true;
      if (!saved.ok) {
        draft.error = saved.reason ?? "Не удалось сохранить результат.";
      } else {
        if (!incomingOperationIsCurrent(captured)) return true;
        const savedEvidence = incomingReceiptEvidence(
          getState(), draft.pendingOperationId, draft.pendingNormalizedRequest,
        );
        if (!incomingOperationIsCurrent(captured)) return true;
        if (savedEvidence.status !== "applied") {
          active.appliedUnsaved = false;
          draft.stage = "verification";
          draft.error = savedEvidence.reason ??
            "Сохранение выполнено, но применение не подтверждено.";
        } else {
          draft.appliedReceipt = savedEvidence.receipt;
          active.appliedUnsaved = false;
          draft.stage = draft.pendingNormalizedRequest?.replyKind ? "reply-result" : "result";
          active.status = "Сохранение выполнено.";
        }
      }
    } catch (error) {
      if (!incomingOperationIsCurrent(captured)) return true;
      draft.error = error instanceof Error ? error.message : String(error);
    } finally {
      if (incomingOperationIsCurrent(captured)) active.submitting = false;
    }
    if (incomingOperationIsCurrent(captured)) render();
    return true;
  }
  if (action === "incoming-verify") {
    const captured = captureIncomingOperation(active, draft);
    if (!incomingOperationIsCurrent(captured)) return true;
    try {
      const evidence = draft.pendingOperationId && draft.pendingNormalizedRequest
        ? incomingReceiptEvidence(
          getState(), draft.pendingOperationId, draft.pendingNormalizedRequest,
        )
        : { status: "unknown", reason: "Нет сохранённого запроса для проверки." };
      if (!incomingOperationIsCurrent(captured)) return true;
      if (evidence.status === "applied") {
        draft.appliedReceipt = evidence.receipt;
        draft.stage = "save-recovery";
        active.appliedUnsaved = true;
        active.submitting = true;
        try {
          const saved = retryPersistedState();
          if (!incomingOperationIsCurrent(captured)) return true;
          if (saved.ok) {
            const savedEvidence = incomingReceiptEvidence(
              getState(), draft.pendingOperationId, draft.pendingNormalizedRequest,
            );
            if (!incomingOperationIsCurrent(captured)) return true;
            if (savedEvidence.status === "applied") {
              draft.appliedReceipt = savedEvidence.receipt;
              active.appliedUnsaved = false;
              draft.stage = draft.pendingNormalizedRequest?.replyKind ? "reply-result" : "result";
            } else {
              active.appliedUnsaved = false;
              draft.stage = "verification";
              draft.error = savedEvidence.reason ??
                "Сохранение выполнено, но применение не подтверждено.";
            }
          } else {
            draft.error = saved.reason ?? "Не удалось сохранить результат.";
          }
        } finally {
          if (incomingOperationIsCurrent(captured)) active.submitting = false;
        }
      } else {
        draft.stage = "verification";
        draft.error = evidence.reason ?? "Receipt отсутствует; исход операции неизвестен.";
      }
    } catch (error) {
      if (!incomingOperationIsCurrent(captured)) return true;
      draft.error = error instanceof Error ? error.message : String(error);
    }
    if (incomingOperationIsCurrent(captured)) render();
    return true;
  }
  if (action === "incoming-save-success" || action === "incoming-save-failure") {
    const outcome = action === "incoming-save-success" ? "success" : "failure";
    if (draft.stage === "save-consequence" && draft.saveDraft?.amendment) {
      draft.saveDraft.finalOutcomeMode = "manual";
      draft.saveDraft.finalManualOutcome = outcome;
    } else {
      draft.saveDraft.baseOutcomeMode = "manual";
      draft.saveDraft.baseManualOutcome = outcome;
      draft.stage = "save-consequence";
    }
  } else if (action === "incoming-save-continue") {
    const projection = projectSavingThrow(state, draft.saveDraft);
    if (projection.ok && projection.baseOutcome != null) {
      draft.saveDraft.baseOutcomeMode = "auto";
      draft.saveDraft.baseManualOutcome = null;
      draft.stage = "save-consequence";
    } else {
      draft.error = projection.reason ?? "Сначала укажите исход спасброска.";
    }
  } else if (action === "incoming-save-override") {
    if (draft.stage === "save-consequence" && draft.saveDraft.amendment) {
      draft.saveDraft.finalOutcomeMode = "manual";
      draft.saveDraft.finalManualOutcome = null;
    } else {
      draft.saveDraft.baseOutcomeMode = "manual";
      draft.saveDraft.baseManualOutcome = null;
      draft.stage = "save-input";
    }
  } else if (action === "incoming-save-auto") {
    draft.saveDraft.baseOutcomeMode = "auto";
    draft.saveDraft.baseManualOutcome = null;
    draft.saveDraft.finalOutcomeMode = "auto";
    draft.saveDraft.finalManualOutcome = null;
  } else if (action === "incoming-save-auto-final") {
    draft.saveDraft.finalOutcomeMode = "auto";
    draft.saveDraft.finalManualOutcome = null;
  } else if (action === "incoming-save-amendment") {
    if (draft.saveDraft?.amendment === "base:spirit-of-tranquility") {
      render();
      return true;
    }
    const projection = projectSavingThrow(getState(), draft.saveDraft);
    if (!projection.ok || projection.baseOutcome !== "failure" ||
        projection.amendmentAvailability?.availability !== true) {
      draft.error = projection.amendmentAvailability?.reason ??
        projection.reason ?? "Дух спокойствия сейчас недоступен.";
    } else {
      draft.saveDraft.amendment = "base:spirit-of-tranquility";
      draft.saveDraft.finalOutcomeMode = "auto";
      draft.saveDraft.finalManualOutcome = null;
      draft.error = "";
    }
  } else if (action === "incoming-save-amendment-decline") {
    draft.saveDraft.amendment = null;
    draft.saveDraft.finalOutcomeMode = "auto";
    draft.saveDraft.finalManualOutcome = null;
    draft.error = "";
  } else if (action === "incoming-save-unknown") {
    if (draft.saveDraft?.amendment) {
      draft.saveDraft.finalOutcomeMode = "manual";
      draft.saveDraft.finalManualOutcome = "unknown";
    } else {
      draft.saveDraft.baseOutcomeMode = "manual";
      draft.saveDraft.baseManualOutcome = "unknown";
    }
    draft.stage = "save-consequence";
  } else if (action === "incoming-set-has-damage") {
    draft.saveDraft.hasDamage = true;
  } else if (action === "incoming-set-no-damage") {
    draft.saveDraft.hasDamage = false;
  }
  else if (action === "incoming-hit") {
    if (draft.stage !== "outcome" ||
        !["melee", "projectile", "melee-spell", "ranged-spell"].includes(draft.source)) return true;
    draft.outcome = "hit";
    draft.stage = "damage";
  }
  else if (action === "incoming-miss") {
    if (draft.stage !== "outcome" ||
        !["melee", "projectile", "melee-spell", "ranged-spell"].includes(draft.source)) return true;
    draft.outcome = "miss";
    draft.stage = "miss-response";
  } else   if (action === "incoming-finish-miss") {
    finishCurrentSession({ validateBattleContext: true });
    return true;
  } else if (action === "incoming-ebb-save") {
    const liveOwner = getSessionContext();
    if (!isCurrentSession(active.owner) ||
        liveOwner.characterId !== active.owner.characterId ||
        liveOwner.sessionGeneration !== active.owner.sessionGeneration ||
        !incomingContextIsCurrent(draft, state, liveOwner)) {
      draft.stage = "expired";
      draft.error = "Контекст боя изменился.";
    } else if (Number(state.profile?.level) < 6) {
      draft.stage = "miss-response";
      draft.error = "Ebb & Flow доступна с 6 уровня.";
    } else if (state.ui?.turn?.reactionUsed === true) {
      draft.stage = "miss-response";
      draft.error = "Реакция уже использована в этом ходу.";
    } else {
      draft.stage = "ebb-save";
      return true;
    }
  } else if (action === "incoming-ebb-save-outcome") {
    const liveOwner = getSessionContext();
    const outcome = button?.dataset?.targetSaveOutcome;
    if (!["success", "failure", "unknown"].includes(outcome) ||
        !isCurrentSession(active.owner) ||
        !incomingContextIsCurrent(draft, state, liveOwner)) return true;
    {
      const request = {
        kind: "ebb-and-flow",
        mode: "dexterity-save",
        triggerConfirmed: true,
        targetSaveOutcome: outcome,
        battleId: draft.battleId,
        eventId: draft.eventId,
        phaseAtOpen: draft.phaseAtOpen,
        ownTurnIdAtOpen: draft.ownTurnIdAtOpen,
      };
      return commitIncomingRequest(active, draft, request, draft.operationIds.reply, "miss-response");
    }
  } else if (action === "incoming-open-counter" || action === "incoming-open-return" ||
      action === "incoming-ebb-unarmed") {
    const replyKind = action === "incoming-open-counter" ? "deflect-counter"
      : action === "incoming-open-return" ? "missile-return" : "ebb-unarmed";
    const parentOperationId = replyKind === "ebb-unarmed" ? null : draft.appliedReceipt?.id;
    const continuationId = replyKind === "missile-return"
      ? state.monk?.techniqueRuntime?.deflectContinuation?.id ?? null : null;
    draft.replyDraft = {
      replyKind,
      parentOperationId,
      parentSource: replyKind === "deflect-counter" ? draft.source : null,
      continuationId,
      trigger: replyKind === "ebb-unarmed" ? "melee-miss" : null,
      attack: {
        rollMode: "normal",
        firstD20: "",
        secondD20: null,
        targetArmorClass: "",
        dmHitResult: null,
        targetLabel: "",
      },
      damageRolls: [],
    };
    draft.stage = "reply-input";
  } else if (action === "incoming-reply-hit" || action === "incoming-reply-miss") {
    if (!draft.replyDraft) return true;
    draft.replyDraft.attack.dmHitResult =
      action === "incoming-reply-hit" ? "hit" : "miss";
    draft.replyDraft.damageRolls = [];
    draft.stage = action === "incoming-reply-hit" ? "reply-damage" : "reply-input";
    if (action === "incoming-reply-miss") {
      const preview = previewIncomingReply(getState(), incomingRequestForDraft(draft));
      if (preview.ok) draft.replyDraft.previewFingerprint = JSON.stringify(preview);
      return commitIncomingReplyRequest(active, draft);
    }
  } else if (action === "incoming-reply-submit") {
    if (!draft.replyDraft) return true;
    const request = incomingRequestForDraft(draft);
    const attackPreview = previewIncomingReplyAttack(state, request);
    if (!attackPreview.ok) {
      draft.error = attackPreview.reason;
      render();
      return true;
    }
    if (attackPreview.attack.hitResult) {
      if (draft.stage !== "reply-damage" ||
          draft.replyDraft.damageRolls.length !== attackPreview.requiredDamageDice) {
        if (draft.replyDraft.damageRolls.length !== attackPreview.requiredDamageDice) {
          draft.replyDraft.damageRolls = [];
        }
        draft.stage = "reply-damage";
        draft.error = "";
        render();
        getWorkspaceHost()?.querySelector(
          '[data-workspace-field][name="replyDamage1"]',
        )?.focus({ preventScroll: true });
        return true;
      }
    } else if (draft.stage === "reply-damage") {
      draft.replyDraft.damageRolls = [];
      draft.stage = "reply-input";
      draft.error = "";
      render();
      focusWorkspaceHeading();
      return true;
    }
    const preview = previewIncomingReply(state, request);
    if (!preview.ok) {
      draft.error = preview.reason;
      render();
      return true;
    }
    return commitIncomingReplyRequest(active, draft);
  } else if (action === "incoming-reply-back") {
    draft.stage = draft.stage === "reply-damage" ? "reply-input"
      : draft.replyDraft?.replyKind === "ebb-unarmed" ? "miss-response" : "result";
  } else if (action.startsWith("incoming-source-")) {
    if (draft.stage !== "source") return true;
    const source = action.slice("incoming-source-".length);
    if (!["melee", "projectile", "melee-spell", "ranged-spell", "spell"].includes(source)) return true;
    draft.source = source;
    if (source === "spell") {
      draft.stage = "spell-choice";
    } else {
      const outcome = button?.dataset?.incomingOutcome;
      if (outcome === "hit" || outcome === "miss") {
        draft.outcome = outcome;
        draft.stage = outcome === "hit" ? "damage" : "miss-response";
      } else {
        draft.stage = "outcome";
      }
    }
  } else if (action === "incoming-spell-damage") {
    draft.source = "spell";
    draft.stage = "damage";
  } else if (action === "incoming-spell-save") {
    draft.source = "spell";
    draft.saveDraft ??= createSavingThrowDraft({ ability: "dexterity", source: "spell" });
    draft.saveDraft.source = "spell";
    draft.saveDraft.rollMode = "advantage";
    draft.entryKind = "incoming-spell-save";
    draft.stage = "save-input";
  } else if (action === "incoming-open-deflect") {
    draft.stage = "deflect";
  } else if (action === "incoming-catch") {
    draft.catchChoice = "catch";
  } else if (action === "incoming-skip-catch") {
    draft.catchChoice = "skip";
  } else if (action === "incoming-apply-damage" ||
      action === "incoming-apply-deflection" || action === "incoming-apply-save") {
    if (active.submitting) return true;
    if (action === "incoming-apply-save") {
      const projection = projectSavingThrow(state, draft.saveDraft);
      if (!projection.ok || projection.canCommit !== true) {
        draft.error = projection.reason ?? (projection.needsOutcome
          ? "Уточните исход у ведущего."
          : projection.needsConsequenceChoice ? "Выберите последствие спасброска."
            : "Проверьте параметры спасброска.");
        render();
        return true;
      }
    }
    const liveOwner = getSessionContext();
    if (!isCurrentSession(active.owner) ||
        liveOwner.characterId !== active.owner.characterId ||
        liveOwner.sessionGeneration !== active.owner.sessionGeneration ||
        !incomingContextIsCurrent(draft, state, liveOwner)) {
      draft.stage = "expired";
      draft.error = "Контекст боя или владельца изменился.";
      render();
      return true;
    }
    const operationId = action === "incoming-apply-save"
      ? draft.operationIds.save : draft.operationIds.apply;
    const returnStage = draft.stage;
    const request = action === "incoming-apply-save"
      ? incomingRequestForDraft({ ...draft, stage: "save-consequence" })
      : action === "incoming-apply-damage" ? {
        kind: "direct-damage", damage: draft.rawDamage,
        battleId: draft.battleId, eventId: draft.eventId,
        phaseAtOpen: draft.phaseAtOpen, ownTurnIdAtOpen: draft.ownTurnIdAtOpen,
      }
      : {
        kind: "deflection", damage: draft.rawDamage,
        deflectRoll: draft.rawDeflectRoll, source: draft.source,
        catchChoice: draft.catchChoice, battleId: draft.battleId,
        eventId: draft.eventId, phaseAtOpen: draft.phaseAtOpen,
        ownTurnIdAtOpen: draft.ownTurnIdAtOpen,
      };
    return commitIncomingRequest(active, draft, request, operationId, returnStage);
  }
  render();
  return true;
}





export function openIncomingAttack(invoker = null, options = {}) {
  const state = getState();
  const owner = getSessionContext();
  if (state.profile?.id !== "sara-velaris" || !isWorkspaceOwnerCurrent(owner)) {
    return { ok: false, reason: "Входящее событие доступно только в активном сеансе Сары." };
  }
  const battle = state.battleConsole?.current ?? null;
  if (battle && !["waiting", "own-turn"].includes(battle.phase)) {
    return { ok: false, reason: "Входящее событие недоступно в этой фазе боя." };
  }
  const allowed = {
    source: ["melee", "projectile", "melee-spell", "ranged-spell", "spell"].includes(options.source) ? options.source : null,
    mode: options.mode === "direct-damage" ? "direct-damage" : null,
    saveContext: options.saveContext ? {
      ability: options.saveContext.ability,
      source: options.saveContext.source,
      rollMode: options.saveContext.rollMode,
      d20InputMode: options.saveContext.d20InputMode,
      entryKind: options.saveContext.entryKind,
    } : null,
  };
  if (session?.appliedUnsaved) {
    return { ok: false, reason: "Сначала повторите сохранение уже применённого результата." };
  }
  if (session && !suspendCurrentSession()) {
    return { ok: false, reason: "Сначала завершите сохранение текущего результата." };
  }
  if (!initWorkspaceHost({ onAction: handleAction, onInput: updateInput, onSubmit: handleSubmit })) {
    restoreParentSession();
    return { ok: false, reason: "Рабочая панель не смонтирована." };
  }
  const draft = createIncomingEventDraft(state, owner, allowed);
  if (allowed.saveContext) {
    draft.source = allowed.saveContext.source === "spell" ? "spell" : null;
    draft.stage = "save-input";
    draft.rollDraft = { ...draft.rollDraft, ...draft.saveDraft, kind: "saving-throw" };
  } else if (allowed.source) {
    draft.stage = allowed.source === "spell" ? "spell-choice" : "damage";
  }
  setSession({
    workspaceSessionId: createId("incoming-event"),
    workspaceType: "incoming",
    owner: { ...owner, appInstanceId },
    incomingDraft: draft,
    currentStep: "incoming",
    currentStepKey: `incoming:${draft.eventId}`,
    rawInputsByStep: {},
    operationIdsByIntent: {},
    dirty: false,
    submitting: false,
    minimized: false,
    appliedUnsaved: false,
    internalScrollByStep: {},
    returnTarget: invoker ? { key: "incoming-event" } : null,
  });
  render();
  if (!openWorkspaceHost(invoker)) {
    setSession(null);
    restoreParentSession();
    return { ok: false, reason: "Не удалось открыть входящее событие." };
  }
  return { ok: true, sessionId: session.workspaceSessionId };
}

export function openSaraSavingThrow(invoker = null, options = {}) {
  const ability = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"]
    .includes(options.ability) ? options.ability : "strength";
  const source = ["spell", "other", "unknown"].includes(options.source) ? options.source : "unknown";
  return openIncomingAttack(invoker, {
    saveContext: {
      ability, source,
      rollMode: source === "spell" ? "advantage" : "normal",
      d20InputMode: options.d20InputMode === "selected" ? "selected" : undefined,
      entryKind: options.entryKind === "incoming-spell-save"
        ? "incoming-spell-save" : "standalone-save",
    },
  });
}





export function requestCloseWorkspace() {
  if (!session) return false;
  if (session.submitting || session.appliedUnsaved ||
      hasExplicitWorkspaceVerification(session)) {
    session.error = session.submitting
      ? "Операция выполняется. Панель останется открытой."
      : hasExplicitWorkspaceVerification(session)
        ? "Сначала проверьте результат. Закрытие не отменит и не повторит операцию."
        : "Сначала повторите сохранение. Применённый результат не будет повторён или отброшен.";
    render();
    return false;
  }
  const body = getWorkspaceHost()?.querySelector("[data-workspace-body]");
  if (body) session.internalScrollByStep[session.currentStepKey] = body.scrollTop;
  session.returnStep = session.currentStep;
  session.returnStepKey = session.currentStepKey;
  setStep("confirm-close", session.attackId);
  return true;
}

export function resumeWorkspace(workspaceSessionId) {
  const target = session?.workspaceSessionId === workspaceSessionId
    ? session
    : suspendedSessions.find((entry) => entry.workspaceSessionId === workspaceSessionId);
  if (!target || !isWorkspaceOwnerCurrent(target.owner) ||
      target.owner.appInstanceId !== appInstanceId) {
    return { ok: false, reason: "Рабочая панель относится к другому сеансу персонажа." };
  }
  if (target !== session) {
    if (session && !suspendCurrentSession()) {
      return { ok: false, reason: "Сначала завершите сохранение текущего результата." };
    }
    const index = suspendedSessions.indexOf(target);
    if (index >= 0) suspendedSessions.splice(index, 1);
    setSession(target);
  }
  session.suspended = false;
  session.minimized = false;
  const state = getState();
  if (session.workspaceType === "attack") rehydrateFromState(state);
  render();
  if (!openWorkspaceHost(findInvoker(session.returnTarget?.key))) {
    return { ok: false, reason: "Не удалось возобновить рабочую панель." };
  }
  session.minimized = false;
  document.dispatchEvent(new CustomEvent("action-workspace-visibility-changed"));
  const body = getWorkspaceHost()?.querySelector("[data-workspace-body]");
  if (body) body.scrollTop = session.internalScrollByStep[session.currentStepKey] ?? 0;
  return { ok: true, sessionId: session.workspaceSessionId };
}



function nextAttack() {
  if (!session || session.appliedUnsaved || !requireOwner() ||
      !["checkpoint", "strike-input", "summary"].includes(session.currentStep) ||
      !session.capabilities.canContinueSequence || session.historicalOnly) return;
  const state = getState();
  const sequence = getSequence(state);
  if (!sequenceCurrentForAttack(sequence, state) ||
      getUsedAttackSlots(sequence) >= sequence.maximumAttacks) {
    session.readOnly = true;
    setError("Текущая последовательность больше не допускает новый удар.");
    render();
    return;
  }
  const unresolved = findAwaitingWorkspaceDamage(state, { sequenceId: sequence.id });
  if (unresolved) {
    session.selectedDamage = unresolved;
    setStep("damage-input", unresolved.attack.id);
    return;
  }
  const newAttackId = createId("sara-attack");
  session.rawInputsByStep[stepKey("attack-input", newAttackId)] = {};
  session.strikeParent = null;
  session.relevantPreviewFingerprint = getRelevantFingerprint(state, sequence.id, false);
  session.dirty = false;
  session.capabilities.canRecordAttack = true;
  setStep("attack-input", newAttackId);
}

function selectAttackMode(mode) {
  if (!session || session.workspaceType !== "attack" ||
      session.currentStep !== "attack-input" ||
      !["normal", "advantage", "disadvantage"].includes(mode) ||
      session.submitting) return;
  const draft = getStepDraft();
  draft.rollMode = mode;
  draft.dmExceptionConfirmed = false;
  session.naturalExceptionOutcome = null;
  clearAttackInputFeedback({ hideNaturalException: true });
  session.dirty = true;
  session.error = "";
  const root = getWorkspaceHost();
  const secondRoll = root?.querySelector("[data-workspace-second-d20]");
  const secondInput = secondRoll?.querySelector('input[name="secondD20"]');
  const needsSecond = mode === "advantage" || mode === "disadvantage";
  if (secondRoll) secondRoll.hidden = !needsSecond;
  if (secondInput) secondInput.required = needsSecond;
  for (const button of root?.querySelectorAll('[data-workspace-action^="attack-mode-"]') ?? []) {
    button.setAttribute("aria-pressed", String(button.dataset.workspaceAction === `attack-mode-${mode}`));
  }
  renderWorkspaceAttackPreview(session, getState());
}

function selectRollMode(mode) {
  if (!session || session.workspaceType !== "command" ||
      session.scenarioId !== "character-roll" ||
      session.currentStep !== "command-input" ||
      !["normal", "advantage", "disadvantage"].includes(mode) ||
      session.submitting) return;
  const draft = getStepDraft();
  draft.rollMode = mode;
  if (mode === "normal") draft.secondD20 = "";
  session.dirty = true;
  session.error = "";
  const root = getWorkspaceHost();
  const secondRoll = root?.querySelector("[data-workspace-second-d20]");
  const secondInput = secondRoll?.querySelector('input[name="secondD20"]');
  const needsSecond = mode !== "normal";
  if (secondRoll) secondRoll.hidden = !needsSecond;
  if (secondInput) {
    secondInput.required = needsSecond;
    if (!needsSecond) secondInput.value = "";
  }
  for (const button of root?.querySelectorAll('[data-workspace-action^="roll-mode-"]') ?? []) {
    button.setAttribute("aria-pressed", String(button.dataset.workspaceAction === `roll-mode-${mode}`));
  }
  const modeInput = root?.querySelector('input[name="rollMode"]');
  if (modeInput) modeInput.value = mode;
  renderWorkspaceRollPreview(session, getState());
}

function openStrikeInput() {
  if (!session || session.currentStep !== "checkpoint" ||
      session.appliedUnsaved || session.historicalOnly || !requireOwner()) return;
  const parent = getCurrentWorkspaceStrikeParent(getState(), session.sequenceId, session.attackId);
  const effective = getEffectiveSelectedTechniqueIds(getState());
  if (!parent || ![
    "ll-monk:empowered-strike",
    "ll-monk:stunning-strike",
    "ll-monk:crippling-strike",
    "ll-monk:slowing-strike",
  ].some((id) => effective.has(id))) return;
  session.strikeParent = { sequenceId: parent.sequence.id, attackId: parent.attack.id };
  const key = stepKey("strike-input", parent.attack.id);
  session.rawInputsByStep[key] ??= {};
  setStep("strike-input", parent.attack.id);
}

function continueWithoutTechnique() {
  if (!session || !["checkpoint", "strike-input"].includes(session.currentStep) ||
      session.appliedUnsaved || session.historicalOnly || !requireOwner()) return;
  if (session.currentStep === "strike-input") {
    delete session.rawInputsByStep[session.currentStepKey];
    session.dirty = false;
    session.error = "";
  }
  if (session.capabilities.canContinueSequence) {
    nextAttack();
  } else {
    setStep("summary", session.attackId);
  }
}

function confirmClose() {
  if (!session || session.submitting || session.appliedUnsaved ||
      hasExplicitWorkspaceVerification(session)) return;
  finishCurrentSession();
}

export function hasExplicitWorkspaceVerification(entry) {
  return entry.currentStep === "verification" ||
    entry.incomingDraft?.stage === "verification" ||
    entry.gentlingVerificationRequired === true ||
    entry.operationVerificationRequired === true;
}

function closeAttackRemainder() {
  const sequence = getSequence();
  if (!session || !sequence || sequence.status !== "open" ||
      getUsedAttackSlots(sequence) >= sequence.maximumAttacks ||
      session.submitting || session.appliedUnsaved ||
      hasExplicitWorkspaceVerification(session) || session.historicalOnly ||
      !requireOwner()) return;
  session.submitting = true;
  const result = abandonWorkspaceSequence(
    session.owner,
    sequence.id,
    operationId(`abandon:${sequence.id}`),
  );
  session.submitting = false;
  if (result.status !== "applied") {
    setError(result.reason);
    render();
    return;
  }
  refreshWorkspaceOwnerRevision();
  session.appliedUnsaved = result.persistence?.ok === false;
  if (session.appliedUnsaved) {
    setError("Остаток закрыт в памяти, но не сохранён. Повторите сохранение перед выходом.");
    render();
    return;
  }
  finishCurrentSession();
}

function retrySave() {
  if (!session?.appliedUnsaved || !requireOwner()) return;
  const result = retryPersistedState();
  if (!result.ok) {
    session.status = "Сохранение не удалось; операция не повторялась.";
    render();
    return;
  }
  if (session.gentlingRecovery) {
    refreshWorkspaceOwnerRevision();
    continueAfterGentlingPersistence(session, getState());
  } else {
    session.appliedUnsaved = false;
    session.status = "Сохранение выполнено.";
  }
  render();
}

export function updateInput(field) {
  if (!session || session.submitting) return;
  if (field.type === "radio" && !field.checked) return;
  if (session.workspaceType === "incoming") {
    const draft = session.incomingDraft;
    const replyAttackFields = {
      replyRollMode: "rollMode",
      replyFirstD20: "firstD20",
      replySecondD20: "secondD20",
      replyTargetArmorClass: "targetArmorClass",
    };
    if (draft.replyDraft && field.name === "replyTargetLabel") {
      draft.replyDraft.attack.targetLabel = field.value;
      draft.error = "";
      const preview = getWorkspaceHost()?.querySelector("[data-incoming-preview]");
      if (preview) preview.innerHTML = renderIncomingPreview(session, getState());
      syncIncomingPreviewFingerprint(draft, getState());
      return;
    }
    if (draft.replyDraft && replyAttackFields[field.name]) {
      const key = replyAttackFields[field.name];
      draft.replyDraft.attack[key] = field.value;
      draft.replyDraft.damageRolls = [];
      draft.stage = "reply-input";
      draft.error = "";
      session.dirty = true;
      if (field.name === "replyRollMode") {
        render();
        const control = getWorkspaceHost()?.querySelector(
          `[data-workspace-field][name="${field.name}"]`,
        );
        if (control?.isConnected) control.focus({ preventScroll: true });
        else focusWorkspaceHeading();
      } else {
        const root = getWorkspaceHost();
        const stage = root?.querySelector("[data-incoming-stage]");
        if (stage) stage.dataset.incomingStage = draft.stage;
        const damage = root?.querySelector("[data-incoming-reply-damage]");
        if (damage) damage.innerHTML = renderIncomingReplyDamageControls(session, getState());
        const hitControls = root?.querySelector("[data-incoming-reply-hit-controls]");
        if (hitControls) hitControls.innerHTML = renderIncomingReplyHitControls(session);
        const preview = root?.querySelector("[data-incoming-preview]");
        if (preview) preview.innerHTML = renderIncomingPreview(session, getState());
      }
      syncIncomingPreviewFingerprint(draft, getState());
      return;
    }
    if (draft.replyDraft && ["replyDamage1", "replyDamage2"].includes(field.name)) {
      draft.replyDraft.damageRolls[field.name === "replyDamage1" ? 0 : 1] = field.value;
      draft.error = "";
      const preview = getWorkspaceHost()?.querySelector("[data-incoming-preview]");
      if (preview) preview.innerHTML = renderIncomingPreview(session, getState());
      syncIncomingPreviewFingerprint(draft, getState());
      return;
    }
    if (field.name === "incomingDamage") draft.rawDamage = field.value;
    else if (field.name === "deflectRoll") draft.rawDeflectRoll = field.value;
    else if (field.name === "saveDamage") draft.saveDraft.damage = field.value;
    else if (["saveAbility", "saveSource", "d20InputMode", "firstD20", "secondD20", "rollMode", "dc",
      "damageBasis", "effectProfile"].includes(field.name)) {
      const sourceDecisionChanged = ["saveAbility", "saveSource", "d20InputMode", "firstD20",
        "secondD20", "rollMode", "dc"].includes(field.name);
      if (sourceDecisionChanged) invalidateSaveDecision(draft.saveDraft);
      const key = {
        saveAbility: "ability",
        saveSource: "source",
        saveDamage: "damage",
      }[field.name] ?? field.name;
      draft.saveDraft[key] = field.value;
      if (field.name === "saveSource" && field.value === "spell" &&
          draft.saveDraft.d20InputMode !== "selected") {
        draft.saveDraft.rollMode = "advantage";
      } else if (field.name === "saveSource" && field.value === "spell" &&
          draft.saveDraft.d20InputMode === "selected") {
        draft.saveDraft.rollMode = "preselected";
      }
    }
    syncSaveCompatibility(draft, getState());
    session.dirty = true;
    const structural = ["rollMode", "damageBasis", "effectProfile", "saveAbility",
      "saveSource"].includes(field.name);
    if (structural) {
      draft.error = "";
      const fieldName = field.name;
      render();
      const control = getWorkspaceHost()?.querySelector(
        `[data-workspace-field][name="${fieldName}"]`,
      );
      if (control?.isConnected) control.focus({ preventScroll: true });
      else focusWorkspaceHeading();
      return;
    }
    draft.error = "";
    const preview = getWorkspaceHost()?.querySelector("[data-incoming-preview]");
    if (preview) preview.innerHTML = renderIncomingPreview(session, getState());
    if (["firstD20", "secondD20", "dc", "saveDamage"].includes(field.name) &&
        ["save-input", "save-consequence"].includes(draft.stage)) {
      updateWorkspaceFooter(
        `<div class="incoming-workspace__actions">${renderIncomingSaveFooter(session, getState())}</div>`,
      );
    }
    syncIncomingPreviewFingerprint(draft, getState());
    const catchControls = getWorkspaceHost()?.querySelector("[data-incoming-catch-controls]");
    if (catchControls) catchControls.innerHTML = renderIncomingCatchControls(session, getState());
    return;
  }
  const draft = getStepDraft();
  const previousValue = draft[field.name];
  const previousId = draft.id;
  if (session.workspaceType === "command" && session.scenarioId === "character-roll" &&
      session.currentStep === "roll-pick" && field.name === "rollTab") {
    session.pickTab = ["check", "save", "skill"].includes(field.value) ? field.value : "check";
    draft.kind = session.pickTab === "save" ? "saving-throw" : "ability-check";
    draft.id = session.pickTab === "skill"
      ? Object.keys(SKILL_ID_META)[0] ?? "athletics"
      : "strength";
    delete draft.rollTab;
    session.dirty = true;
    session.error = "";
    session.forceWorkspaceBodyRender = true;
    render();
    getWorkspaceHost()?.querySelector('[data-workspace-field][name="rollTab"]:checked')
      ?.focus({ preventScroll: true });
    return;
  }
  draft[field.name] = field.value;
  if (session.scenarioId === "currency-editor" && /^amount-(cp|sp|ep|gp|pp)$/.test(field.name)) {
    session.currencyDrafts ??= {};
    const mode = draft.mode ?? "set";
    session.currencyDrafts[mode] ??= {};
    session.currencyDrafts[mode][field.name] = field.value;
  }
  if (session.scenarioId === "currency-editor" && field.name === "mode") {
    const mode = ["add", "subtract", "set"].includes(field.value) ? field.value : "set";
    session.currencyDrafts ??= {};
    session.currencyDrafts[mode] ??= {};
    for (const key of ["cp", "sp", "ep", "gp", "pp"]) {
      const name = `amount-${key}`;
      if (Object.prototype.hasOwnProperty.call(session.currencyDrafts[mode], name)) {
        draft[name] = session.currencyDrafts[mode][name];
      } else if (mode === "set") {
        const inventory = getState().inventory ?? {};
        draft[name] = String(inventory.currency?.[key] ?? "0");
      } else {
        draft[name] = "0";
      }
    }
    draft.mode = mode;
    session.currencyDrafts[mode] = Object.fromEntries(
      ["cp", "sp", "ep", "gp", "pp"].map((key) => [
        `amount-${key}`, draft[`amount-${key}`],
      ]),
    );
    render();
    const select = getWorkspaceHost()?.querySelector('[data-workspace-field][name="mode"]');
    select?.focus({ preventScroll: true });
    return;
  }
  if (session.currentStep === "strike-input" &&
      ((field.name === "techniqueId" && previousValue !== field.value) ||
       (field.name === "paymentMode" && previousValue !== field.value) ||
       (field.name === "effect" && previousValue !== field.value))) {
    if (field.name === "effect") {
      draft.effect = field.value;
    } else if (field.name === "paymentMode") {
      draft.paymentMode = field.value;
      draft.paymentModeExplicit = true;
      draft.effect = "";
      draft.practicedConditions = false;
    } else {
      const state = getState();
      const parent = getCurrentWorkspaceStrikeParent(
        state, session.strikeParent?.sequenceId, session.strikeParent?.attackId,
      );
      const technique = MONK_TECHNIQUE_BY_ID.get(field.value);
      draft.paymentMode = getDefaultStrikePaymentMode({
        state,
        sequence: parent?.sequence,
        attack: parent?.attack,
        technique,
      });
      draft.paymentModeExplicit = false;
      draft.effect = "";
      draft.practicedConditions = false;
    }
  }
  if (session.currentStep === "attack-input" &&
      ["firstD20", "secondD20", "rollMode", "profileId"].includes(field.name)) {
    session.naturalExceptionOutcome = null;
    draft.dmExceptionConfirmed = false;
    clearAttackInputFeedback({ hideNaturalException: true });
  } else if (session.currentStep === "attack-input") {
    clearAttackInputFeedback();
  }
  if (session.workspaceType === "command" &&
      field.name === "spellSaveSource" && field.value === "spell" && field.checked) {
    draft.kind = "saving-throw";
    draft.rollMode = "advantage";
  }
  if (session.workspaceType === "command" && session.scenarioId === "character-roll" &&
      field.name === "rollTab") {
    draft.kind = field.value === "save" ? "saving-throw" : "ability-check";
    draft.id = field.value === "skill" ? Object.keys(SKILL_ID_META)[0]
      : ABILITY_KEYS.includes(previousId) ? previousId : "strength";
    delete draft.rollTab;
    session.dirty = true;
    session.error = "";
    session.forceWorkspaceBodyRender = true;
    render();
    getWorkspaceHost()?.querySelector('[data-workspace-field][name="rollTab"]:checked')
      ?.focus({ preventScroll: true });
    return;
  }
  session.dirty = true;
  session.error = "";
  const liveError = getWorkspaceHost()?.querySelector("[data-workspace-error]");
  if (liveError) {
    liveError.textContent = "";
    liveError.hidden = true;
  }
  if (field.name === "rollMode") {
    const secondRoll = getWorkspaceHost()?.querySelector("[data-workspace-second-d20]");
    const secondInput = secondRoll?.querySelector('input[name="secondD20"]');
    const needsSecond = field.value === "advantage" || field.value === "disadvantage";
    if (secondRoll) secondRoll.hidden = !needsSecond;
    if (secondInput) secondInput.required = needsSecond;
  }
  if (session.workspaceType === "command" && session.currentStep === "roll-result" &&
      field.name === "damageBasis") {
    session.forceWorkspaceBodyRender = true;
    render();
    getWorkspaceHost()?.querySelector('[data-workspace-field="damageBasis"]')
      ?.focus({ preventScroll: true });
    return;
  }
  if (session.currentStep === "attack-input") {
    renderWorkspaceAttackPreview(session, getState());
  } else if (session.currentStep === "gentling-input" &&
      ["extraKi", "targetHp", "sum"].includes(field.name)) {
    updateWorkspaceFooter(updateWorkspaceGentlingProjection(session, getState()));
    return;
  } else if (session.currentStep === "seeking-input" && field.name === "rollMode") {
    render();
  } else if (session.currentStep === "seeking-input" &&
      ["firstD20", "secondD20", "targetArmorClass", "dmHitResult", "dmExceptionConfirmed"].includes(field.name)) {
    updateWorkspaceFooter(renderAttackWorkspace(session, getState()).footer);
  } else if (session.currentStep === "damage-input") {
    renderWorkspaceDamagePreview(session);
    updateWorkspaceFooter(renderAttackWorkspace(session, getState()).footer);
  } else if (session.workspaceType === "command" &&
      session.scenarioId === "character-roll" && session.currentStep === "command-input" &&
      ["kind", "spellSaveSource"].includes(field.name)) {
    render();
  } else if (session.workspaceType === "command" &&
      session.scenarioId === "character-roll" && session.currentStep === "command-input") {
    renderWorkspaceRollPreview(session, getState());
  } else if (session.workspaceType === "command" && session.currentStep === "roll-result") {
    renderWorkspaceConsequencePreview(session, getState());
  } else if (session.currentStep === "strike-input" &&
      ["techniqueId", "paymentMode", "effect"].includes(field.name)) {
    render();
  } else if (session.workspaceType === "command" &&
      ["kind", "spellSaveSource"].includes(field.name)) {
    render();
  } else if (session.workspaceType === "command" &&
      session.scenarioId?.startsWith("potion-use:")) {
    renderWorkspacePotionPreview(session, getState());
  } else if (session.workspaceType === "command" &&
      session.currentStep === "command-input" &&
      session.scenarioId === "external-healing") {
    const state = getState();
    renderWorkspaceExternalHealingPreview(session, state);
    updateWorkspaceFooter(renderCommandWorkspace(session, state).footer);
  } else if (session.workspaceType === "command" &&
      session.currentStep === "command-input" &&
      session.scenarioId === "currency-editor") {
    const state = getState();
    renderWorkspaceCurrencyPreview(session, state);
    updateWorkspaceFooter(renderCommandWorkspace(session, state).footer);
  } else if (session.workspaceType === "command" &&
      session.command?.restStage === "edit" && field.name === "add") {
    updateRestReplacementSubchoices(session, getState(), { refreshFields: true });
  } else if (session.workspaceType === "command" &&
      session.command?.restStage === "edit" && field.name === "cantrip1") {
    updateRestReplacementSubchoices(session, getState());
  } else if (session.workspaceType === "command" &&
      session.command?.restStage === "hit-die" && field.name === "roll") {
    renderWorkspaceHitDiePreview(session, getState());
  }
}

function handleSubmitCore(form) {
  if (!session) return;
  if (session.workspaceType === "incoming") {
    session.incomingDraft.error = "Используйте кнопки входящего процесса.";
    render();
    return;
  }
  if (form.dataset.workspaceForm === "attack") {
    session.error = "Итог рассчитан. Выберите «Попадание» или «Промах» после ответа ведущего.";
    render();
  }
  if (form.dataset.workspaceForm === "damage") submitDamage();
  if (form.dataset.workspaceForm === "seeking") submitSeekingStrike();
  if (form.dataset.workspaceForm === "gentling") submitGentlingTouch();
  if (form.dataset.workspaceForm === "command") {
    if (session.scenarioId !== "character-roll") submitCommand();
  }
  if (form.dataset.workspaceForm === "roll-consequence") {
    setError("Проверьте расчёт и выберите способ учёта урона.");
    render();
  }
  if (form.dataset.workspaceForm === "missile-return") submitMissileReturn();
}

function handleActionCore(action, button = null) {
  if (action === "roll-pick-select") {
    if (!session || session.submitting ||
        session.workspaceType !== "command" ||
        session.scenarioId !== "character-roll" ||
        session.currentStep !== "roll-pick") return;
    const id = button?.dataset.rollId;
    const valid = session.pickTab === "skill"
      ? Object.prototype.hasOwnProperty.call(SKILL_ID_META, id)
      : session.pickTab === "save" || session.pickTab === "check"
        ? ABILITY_KEYS.includes(id)
        : false;
    if (!valid) return;
    const kind = session.pickTab === "save" ? "saving-throw" : "ability-check";
    const rollPickKey = session.currentStepKey;
    session.currentStep = "command-input";
    session.currentStepKey = stepKey("command-input", session.scenarioId);
    session.stepLabel = "Подтверждение условий и запись результата";
    session.fromPick = true;
    session.rollPresetLocked = false;
    session.dirty = true;
    session.error = "";
    session.forceWorkspaceBodyRender = true;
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
    delete session.rawInputsByStep[rollPickKey];
    render();
    getWorkspaceHost()?.querySelector("[data-workspace-title]")
      ?.focus({ preventScroll: true });
    return;
  }
  if (action === "end-battle") {
    let owner;
    try {
      const identity = JSON.parse(button?.dataset.battleOwner ?? "");
      if (!Array.isArray(identity) || identity.length !== 2 ||
          typeof identity[0] !== "string" || !Number.isInteger(identity[1])) throw new Error();
      owner = { characterId: identity[0], sessionGeneration: identity[1] };
    } catch {
      const error = getWorkspaceHost()?.querySelector("[data-workspace-error]");
      if (error) { error.hidden = false; error.textContent = "Не удалось проверить владельца кнопки завершения боя."; }
      return;
    }
    const reportSettled = (result) => {
      if (result.status !== "rejected" && result.status !== "verification-required") return;
      const error = getWorkspaceHost()?.querySelector("[data-workspace-error]");
      if (error) {
        error.hidden = false;
        error.textContent = result.status === "verification-required"
          ? "Не удалось подтвердить завершение боя. Повторное выполнение не выполнялось."
          : result.reason;
      }
    };
    requestEndBattle(
      { owner, battleId: button?.dataset.battleId },
      { onSettled: reportSettled },
    );
    return;
  }
  if (session?.workspaceType === "incoming" && action.startsWith("incoming-")) {
    handleIncomingAction(action, button);
    return;
  }
  if (!session) return;
  if (action === "minimize" || action === "roll-defer") {
    return;
  } else if (action === "close") {
    requestCloseWorkspace();
  } else if (action === "stay") {
    session.currentStep = session.returnStep ?? "summary";
    session.currentStepKey = session.returnStepKey ?? stepKey(session.currentStep, session.attackId);
    session.returnStep = null;
    session.returnStepKey = null;
    session.error = "";
    render();
    const body = getWorkspaceHost()?.querySelector("[data-workspace-body]");
    if (body) body.scrollTop = session.internalScrollByStep[session.currentStepKey] ?? 0;
    focusWorkspaceHeading();
  } else if (action === "confirm-close") {
    confirmClose();
  } else if (action === "submit-attack") {
    session.error = "Выберите исход атаки кнопкой «Попадание» или «Промах».";
    render();
  } else if (action === "attack-separate-action") {
    session.confirmSeparateAction = true;
    session.error = "Выберите «Попадание» или «Промах» для дополнительного действия.";
    render();
  } else if (action === "attack-hit") {
    submitAttack("hit", button);
  } else if (action === "attack-miss") {
    submitAttack("miss", button);
  } else if (action.startsWith("attack-mode-")) {
    selectAttackMode(action.slice("attack-mode-".length));
  } else if (action.startsWith("roll-mode-")) {
    selectRollMode(action.slice("roll-mode-".length));
  } else if (action === "record-roll") {
    submitRollOutcome(button?.dataset.rollOutcome);
  } else if (action === "roll-outcome") {
    submitRollOutcome(button?.dataset.rollOutcome);
  } else if (action === "roll-edit-outcome") {
    if (session.currentStep === "roll-result" && session.rollRecord &&
        (session.rollRecord.manualOutcome != null || session.rollRecord.dcResult != null) &&
        !session.appliedUnsaved) {
      session.correctingOutcome = true;
      render();
    }
  } else if (action === "roll-cancel-outcome") {
    session.correctingOutcome = false;
    render();
  } else if (action === "roll-amend-mantle-preview" || action === "roll-amend-mantle") {
    applyRollAmendment("ll-monk:mantle-of-courtesy");
  } else if (action === "roll-amend-spirit-preview" || action === "roll-amend-spirit") {
    applyRollAmendment("ll-monk:indomitable-spirit");
  } else if (action === "roll-no-damage") {
    submitRollConsequence("no-damage");
  } else if (action === "roll-has-damage" || action === "roll-begin-damage") {
    submitRollConsequence("has-damage");
  } else if (action === "roll-apply-consequence") {
    submitRollConsequence("apply-to-character");
  } else if (action === "roll-track-consequence") {
    submitRollConsequence("tracked-elsewhere");
  } else if (action === "submit-damage") {
    submitDamage();
  } else if (action === "cancel-attack-draft" &&
      session.workspaceType === "attack" &&
      (["attack-action", "flurry", "bonus-unarmed"].includes(session.sequenceKind) ||
       session.opportunityIntent) &&
      !session.historicalOnly && !session.readOnly &&
      (session.pendingAttackIntent || session.currentStep === "attack-input") &&
      !session.submitting && !session.appliedUnsaved) {
    if (session.opportunityIntent) {
      session.pendingAttackIntent = null;
      session.opportunityIntent = null;
      session.selectedDamage = null;
      session.confirmSeparateAction = false;
      session.dirty = false;
      finishCurrentSession({ validateBattleContext: true });
      return;
    }
    const sequence = getSequence();
    const savedSlots = getUsedAttackSlots(sequence);
    session.pendingAttackIntent = null;
    session.selectedDamage = null;
    session.confirmSeparateAction = false;
    session.dirty = false;
    if (savedSlots > 0) {
      const previousAttack = [...(sequence?.resolvedAttacks ?? [])].reverse()
        .find((entry) => entry.damageStatus !== "awaiting-damage");
      if (previousAttack) {
        session.attackId = previousAttack.id;
        session.strikeParent = getCurrentWorkspaceStrikeParent(
          getState(), sequence.id, previousAttack.id,
        ) ? { sequenceId: sequence.id, attackId: previousAttack.id } : null;
      }
      session.capabilities.canContinueSequence = Boolean(sequence &&
        sequence.status === "open" && getUsedAttackSlots(sequence) < sequence.maximumAttacks);
      session.capabilities.canRecordAttack = session.capabilities.canContinueSequence;
      session.currentStep = "checkpoint";
      session.currentStepKey = stepKey("checkpoint", session.attackId);
      render();
    } else {
      finishCurrentSession();
    }
  } else if (action === "cancel-seeking-draft" &&
      session.workspaceType === "attack" && session.seekingIntent &&
      ["seeking-input", "damage-input"].includes(session.currentStep) &&
      !session.readOnly && !session.submitting && !session.appliedUnsaved) {
    const returnAttackId = session.seekingIntent.returnAttackId;
    session.seekingIntent = null;
    session.pendingSeekingIntent = null;
    session.seekingTask = null;
    session.selectedDamage = null;
    session.dirty = false;
    session.attackId = returnAttackId;
    session.currentStep = "checkpoint";
    session.currentStepKey = stepKey("checkpoint", returnAttackId);
    session.strikeParent = null;
    render();
  } else if (action === "apply-command") {
    submitCommand();
  } else if (action === "edit-rest-replacement" &&
      session.command?.restStage === "offer") {
    session.scenarioId = buildRestReplacementCommandId("edit", session.command.restId);
    session.command = getCommandDescriptor(getState(), session.scenarioId);
    session.currentStepKey = stepKey("command-input", session.scenarioId);
    session.rawInputsByStep[session.currentStepKey] = {};
    session.error = "";
    render();
  } else if (action === "cancel-rest-replacement" &&
      session.command?.restStage === "edit") {
    session.scenarioId = buildRestReplacementCommandId("offer", session.command.restId);
    session.command = getCommandDescriptor(getState(), session.scenarioId);
    session.currentStepKey = stepKey("command-input", session.scenarioId);
    session.error = "";
    render();
  } else if (action === "decline-rest-replacement" &&
      session.currentStep === "command-input" &&
      session.command?.restStage === "offer" && !session.submitting &&
      !session.appliedUnsaved && requireOwner()) {
    const restId = session.command.restId;
    session.submitting = true;
    const result = declineSaraRestReplacement(session.owner, {
      id: operationId(`decline-rest:${restId}`),
      restId,
    });
    session.submitting = false;
    if (result.status !== "applied") setError(result.reason);
    else {
      refreshWorkspaceOwnerRevision();
      session.resultMessage = "Замена техники отклонена. Остальные последствия отдыха сохранены.";
      session.currentStep = "command-result";
      session.currentStepKey = stepKey("command-result", restId);
    }
    if (result.status === "applied") {
      session.appliedUnsaved = result.persistence?.ok === false;
    }
    render();
  } else if (action === "finish-short-rest" &&
      session.currentStep === "command-input" &&
      session.command?.restStage === "hit-die" && !session.submitting &&
      !session.appliedUnsaved && requireOwner()) {
    const restId = session.command.restId;
    session.submitting = true;
    const result = finishSaraShortRest(session.owner, {
      id: operationId(`finish-short-rest:${restId}`),
      restId,
    });
    session.submitting = false;
    if (result.status !== "applied") setError(result.reason);
    else {
      refreshWorkspaceOwnerRevision();
      session.resultMessage = "Лечение короткого отдыха завершено.";
      session.currentStep = "command-result";
      session.currentStepKey = stepKey("command-result", restId);
    }
    if (result.status === "applied") {
      session.appliedUnsaved = result.persistence?.ok === false;
    }
    render();
  } else if (action === "return-missile") {
    openMissileReturnForm();
  } else if (action === "decline-return-missile") {
    declineMissileReturn();
  } else if (action === "deflect-counter") {
    startDeflectCounter();
  } else if (action === "submit-missile-return") {
    submitMissileReturn();
  } else if (action === "apply-strike") {
    applyStrikeToCurrentHit();
  } else if (action === "begin-seeking") {
    beginSeekingStrikeRoute(button);
  } else if (action === "begin-gentling") {
    beginGentlingTouchRoute();
  } else if (action === "submit-seeking") {
    submitSeekingStrike();
  } else if (action === "submit-gentling") {
    submitGentlingTouch();
  } else if (action === "cancel-contextual" &&
      session.currentStep === "gentling-input") {
    cancelGentlingDraft();
  } else if (action === "open-strike") {
    openStrikeInput();
  } else if (action === "no-technique-continue") {
    continueWithoutTechnique();
  } else if (action === "submit-roll-followup") {
    submitRollFollowup();
  } else if (action === "roll-amend-mantle") {
    applyRollAmendment("ll-monk:mantle-of-courtesy");
  } else if (action === "roll-amend-spirit") {
    applyRollAmendment("ll-monk:indomitable-spirit");
  } else if (action === "done") {
    confirmClose();
  } else if (action === "close-attack-remainder") {
    closeAttackRemainder();
  } else if (action === "outside-damage") {
    markDamageOutside();
  } else if (action === "next-attack") {
    nextAttack();
  } else if (action === "finish-attack") {
    if (!session.submitting && !session.appliedUnsaved &&
        !hasExplicitWorkspaceVerification(session)) {
      setStep("summary", session.attackId);
      finishCurrentSession();
    }
  } else if (action === "summary") {
    setStep("summary", session.attackId);
  } else if (action === "finish-workspace") {
    if (session.currentStep === "summary" && !session.submitting &&
        !session.appliedUnsaved &&
        !hasExplicitWorkspaceVerification(session)) finishCurrentSession();
  } else if (action === "retry-save") {
    retrySave();
  } else if (action === "back" &&
      !((session.pendingAttackIntent || session.pendingSeekingIntent) &&
        (session.readOnly || session.submitting || session.appliedUnsaved))) {
    if (session.workspaceType === "command" && session.scenarioId === "character-roll" &&
        session.currentStep === "command-input" && session.fromPick === true &&
        !session.submitting && !session.appliedUnsaved) {
      const draft = session.rawInputsByStep?.[session.currentStepKey] ?? {};
      const kind = draft.kind === "saving-throw" ? "saving-throw" : "ability-check";
      const id = draft.id ?? "strength";
      delete session.rawInputsByStep[session.currentStepKey];
      session.currentStep = "roll-pick";
      session.currentStepKey = stepKey("roll-pick", session.scenarioId);
      session.stepLabel = "Выберите проверку, спасбросок или навык";
      session.pickTab = session.pickTab === "save" || session.pickTab === "skill"
        ? session.pickTab
        : kind === "saving-throw" ? "save"
          : SKILL_ID_META[id] ? "skill" : "check";
      session.rawInputsByStep[session.currentStepKey] = { kind, id };
      session.fromPick = false;
      session.dirty = true;
      session.error = "";
      session.forceWorkspaceBodyRender = true;
      render();
      getWorkspaceHost()?.querySelector("[data-workspace-title]")
        ?.focus({ preventScroll: true });
    } else if (session.currentStep === "damage-input" && session.pendingSeekingIntent &&
        !session.readOnly && !session.submitting && !session.appliedUnsaved) {
      const intent = session.pendingSeekingIntent;
      session.pendingSeekingIntent = null;
      session.selectedDamage = null;
      session.currentStep = "seeking-input";
      session.currentStepKey = stepKey("seeking-input",
        `${intent.attackId}:${intent.invocationId}`);
      session.dirty = true;
      render();
    } else if (session.currentStep === "damage-input" && session.pendingAttackIntent &&
        !session.readOnly && !session.submitting && !session.appliedUnsaved) {
      session.pendingAttackIntent = null;
      session.currentStep = "attack-input";
      session.currentStepKey = stepKey("attack-input", session.attackId);
      session.selectedDamage = null;
      session.dirty = true;
      render();
    } else {
      requestCloseWorkspace();
    }
  }
}

function autoAdvanceCheckpoint() {
  if (!session || session.currentStep !== "checkpoint" || !session.strikeParent ||
      session.appliedUnsaved || session.historicalOnly || session.readOnly ||
      session.submitting) return;
  const state = getState();
  const parent = getCurrentWorkspaceStrikeParent(
    state, session.strikeParent.sequenceId, session.strikeParent.attackId,
  );
  if (!parent || hasUsableStrike(state, parent.sequence, parent.attack)) return;
  continueWithoutTechnique();
}

export function handleSubmit(form) {
  handleSubmitCore(form);
  autoAdvanceCheckpoint();
}

export function handleAction(action, button = null) {
  handleActionCore(action, button);
  autoAdvanceCheckpoint();
}
