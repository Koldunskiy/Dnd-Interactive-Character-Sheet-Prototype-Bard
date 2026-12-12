import {
  commitIncomingReply,
  previewIncomingReply,
} from "../actions/combat-actions.js";
import {
  incomingContextIsCurrent,
} from "../battle/incoming-event-draft.js";
import {
  commitIncomingEvent,
  normalizeIncomingEventRequest,
  previewIncomingEvent,
} from "../actions/incoming-event.js";
import {
  getSessionContext,
  getState,
} from "../state.js";
import { captureIncomingOperation, clearIncomingPending, incomingOperationIsCurrent, incomingReceiptEvidence, incomingRequestForDraft, stableIncomingPreview } from "./incoming-support.js";
import { render } from "./view.js";

export function commitIncomingReplyRequest(active, draft) {
  const captured = captureIncomingOperation(active, draft);
  if (!incomingOperationIsCurrent(captured)) return true;
  const context = getSessionContext();
  const state = getState();
  if (!incomingContextIsCurrent(draft, state, context)) {
    draft.stage = "expired";
    draft.error = "Контекст боя изменился.";
    render();
    return true;
  }
  const request = incomingRequestForDraft(draft);
  const preview = previewIncomingReply(state, request);
  if (!incomingOperationIsCurrent(captured)) return true;
  if (!preview.ok) {
    draft.error = preview.reason;
    render();
    return true;
  }
  const normalized = preview.request;
  const fingerprint = JSON.stringify(preview);
  if (draft.replyDraft.previewFingerprint &&
      draft.replyDraft.previewFingerprint !== fingerprint) {
    draft.replyDraft.previewFingerprint = fingerprint;
    draft.error = "Предварительный результат изменился. Проверьте расчёт и подтвердите ещё раз.";
    render();
    return true;
  }
  draft.pendingOperationId = draft.operationIds.reply;
  draft.pendingNormalizedRequest = structuredClone(normalized);
  draft.pendingReturnStage = "reply-input";
  active.submitting = true;
  try {
    const result = commitIncomingReply(context, normalized, draft.operationIds.reply);
    if (!incomingOperationIsCurrent(captured)) return true;
    let evidence;
    let inspectionError = null;
    try {
      evidence = incomingReceiptEvidence(getState(), draft.operationIds.reply, normalized);
    } catch (errorDuringInspection) {
      inspectionError = errorDuringInspection;
    }
    if (!incomingOperationIsCurrent(captured)) return true;
    if (evidence?.status === "applied") {
      draft.appliedReceipt = evidence.receipt;
      draft.stage = result.persistence?.ok === false ? "save-recovery" : "reply-result";
      active.appliedUnsaved = result.persistence?.ok === false;
      active.status = "Ответный удар записан.";
    } else if (inspectionError) {
      draft.stage = "verification";
      active.appliedUnsaved = true;
      draft.error = inspectionError instanceof Error
        ? inspectionError.message : String(inspectionError);
    } else if (result.code === "operation-id-collision" ||
        result.code === "duplicate-operation" ||
        ["applied", "replayed"].includes(result.status)) {
      draft.stage = "verification";
      active.appliedUnsaved = true;
      draft.error = result.reason ?? evidence.reason ??
        "Не удалось подтвердить canonical receipt ответного удара.";
    } else if (result.code === "pre-commit-rejected") {
      clearIncomingPending(draft, active);
      draft.stage = "reply-input";
      draft.error = result.reason ?? "Ответный удар отклонён до применения.";
    } else {
      draft.stage = "verification";
      active.appliedUnsaved = true;
      draft.error = result.reason ?? evidence.reason ??
        "Исход ответного удара неизвестен; повторное применение заблокировано.";
    }
  } catch (error) {
    if (!incomingOperationIsCurrent(captured)) return true;
    let evidence = { status: "unknown" };
    let inspectionError = null;
    try {
      evidence = incomingReceiptEvidence(getState(), draft.operationIds.reply, normalized);
    } catch (errorDuringInspection) {
      inspectionError = errorDuringInspection;
    }
    if (!incomingOperationIsCurrent(captured)) return true;
    if (evidence.status === "applied") {
      draft.appliedReceipt = evidence.receipt;
      draft.stage = "save-recovery";
    } else {
      draft.stage = "verification";
    }
    active.appliedUnsaved = true;
    const reason = inspectionError ?? evidence.reason ?? error;
    draft.error = reason instanceof Error ? reason.message : String(reason);
  } finally {
    if (incomingOperationIsCurrent(captured)) active.submitting = false;
  }
  if (incomingOperationIsCurrent(captured)) render();
  return true;
}

export function commitIncomingRequest(active, draft, request, operationId, returnStage) {
  const captured = captureIncomingOperation(active, draft);
  if (!incomingOperationIsCurrent(captured)) return true;
  const initialContext = getSessionContext();
  const state = getState();
  if (!incomingContextIsCurrent(draft, state, initialContext)) {
    if (incomingOperationIsCurrent(captured)) {
      draft.stage = "expired";
      draft.error = "Контекст боя изменился.";
      render();
    }
    return true;
  }
  const preview = previewIncomingEvent(state, request);
  if (!incomingOperationIsCurrent(captured)) return true;
  if (!preview.ok) {
    draft.error = preview.reason;
    if (incomingOperationIsCurrent(captured)) render();
    return true;
  }
  const fingerprint = stableIncomingPreview(preview);
  if (draft.previewConfirmationRequired ||
      draft.previewFingerprint && draft.previewFingerprint !== fingerprint) {
    draft.previewConfirmationRequired = false;
    draft.previewFingerprint = fingerprint;
    draft.error = "Предварительный результат изменился. Проверьте обновлённый расчёт и подтвердите ещё раз.";
    if (incomingOperationIsCurrent(captured)) render();
    return true;
  }
  const normalized = normalizeIncomingEventRequest(request, state);
  if (!incomingOperationIsCurrent(captured)) return true;
  if (!normalized.ok) {
    draft.error = normalized.reason;
    if (incomingOperationIsCurrent(captured)) render();
    return true;
  }
  const commitContext = getSessionContext();
  const commitState = getState();
  if (!incomingOperationIsCurrent(captured) ||
      commitContext.characterId !== captured.owner.characterId ||
      commitContext.sessionGeneration !== captured.owner.sessionGeneration ||
      !incomingContextIsCurrent(draft, commitState, commitContext)) return true;
  if (commitContext.stateRevision !== initialContext.stateRevision) {
    const refreshedPreview = previewIncomingEvent(commitState, request);
    if (!incomingOperationIsCurrent(captured)) return true;
    if (!refreshedPreview.ok || stableIncomingPreview(refreshedPreview) !== fingerprint) {
      draft.previewConfirmationRequired = false;
      draft.previewFingerprint = stableIncomingPreview(refreshedPreview);
      draft.error = refreshedPreview.reason ??
        "Предварительный результат изменился. Проверьте обновлённый расчёт и подтвердите ещё раз.";
      if (incomingOperationIsCurrent(captured)) render();
      return true;
    }
  }
  const commitNormalized = normalizeIncomingEventRequest(request, commitState);
  if (!incomingOperationIsCurrent(captured)) return true;
  if (!commitNormalized.ok) {
    draft.error = commitNormalized.reason;
    render();
    return true;
  }
  draft.pendingOperationId = operationId;
  draft.pendingNormalizedRequest = structuredClone(commitNormalized.request);
  draft.pendingReturnStage = returnStage;
  active.submitting = true;
  try {
    const result = commitIncomingEvent(commitContext, request, operationId);
    if (!incomingOperationIsCurrent(captured)) return true;
    if (result.status === "applied" || result.status === "replayed") {
      if (!incomingOperationIsCurrent(captured)) return true;
      const evidence = incomingReceiptEvidence(
        getState(), operationId, draft.pendingNormalizedRequest,
      );
      if (!incomingOperationIsCurrent(captured)) return true;
      if (evidence.status === "applied") {
        draft.appliedReceipt = evidence.receipt;
        draft.stage = result.persistence?.ok === false ? "save-recovery" : "result";
        active.appliedUnsaved = result.persistence?.ok === false;
        active.status = active.appliedUnsaved
          ? "Применено в памяти; повторите сохранение."
          : "Входящее событие записано.";
      } else {
        draft.stage = "verification";
        draft.error = evidence.reason ?? "Не удалось подтвердить receipt операции.";
        active.appliedUnsaved = true;
      }
    } else if (result.reason === "duplicate-operation") {
      draft.stage = "verification";
      draft.error = result.reason;
      active.appliedUnsaved = true;
    } else if (result.code === "operation-id-collision") {
      draft.stage = "verification";
      active.appliedUnsaved = true;
      draft.error = result.reason;
    } else {
      if (!incomingOperationIsCurrent(captured)) return true;
      const evidence = incomingReceiptEvidence(
        getState(), operationId, draft.pendingNormalizedRequest, true,
      );
      if (!incomingOperationIsCurrent(captured)) return true;
      if (evidence.status === "applied") {
        draft.appliedReceipt = evidence.receipt;
        draft.stage = result.persistence?.ok === false ? "save-recovery" : "result";
        active.appliedUnsaved = result.persistence?.ok === false;
      } else {
        clearIncomingPending(draft, active);
        draft.stage = returnStage;
        draft.error = result.reason ?? "Входящее событие не применено.";
      }
    }
  } catch (error) {
    if (!incomingOperationIsCurrent(captured)) return true;
    let evidence = { status: "unknown" };
    let inspectionError = null;
    try {
      if (!incomingOperationIsCurrent(captured)) return true;
      evidence = incomingReceiptEvidence(
        getState(), operationId, draft.pendingNormalizedRequest,
      );
      if (!incomingOperationIsCurrent(captured)) return true;
    } catch (verificationError) {
      inspectionError = verificationError;
    }
    if (!incomingOperationIsCurrent(captured)) return true;
    if (evidence.status === "applied") {
      draft.appliedReceipt = evidence.receipt;
      draft.stage = "save-recovery";
      active.appliedUnsaved = true;
    } else {
      draft.stage = "verification";
      active.appliedUnsaved = true;
    }
    const reason = inspectionError ?? evidence.reason ?? error;
    draft.error = reason instanceof Error ? reason.message : String(reason);
  } finally {
    if (incomingOperationIsCurrent(captured)) active.submitting = false;
  }
  if (incomingOperationIsCurrent(captured)) render();
  return true;
}
