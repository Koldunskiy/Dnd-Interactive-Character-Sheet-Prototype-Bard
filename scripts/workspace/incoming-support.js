import {
  previewIncomingReply,
  readIncomingReplyReceipt,
} from "../actions/combat-actions.js";
import {
  incomingEventRequestsMatch,
  previewIncomingEvent,
  readIncomingEventReceipt,
} from "../actions/incoming-event.js";
import {
  buildCompletedSaveRequest,
  projectSavingThrow,
} from "../rolls/saving-throw-flow.js";
import {
  getSessionContext,
  isCurrentSession,
  getState,
} from "../state.js";
import { session } from "./session-store.js";

export function incomingReceiptEvidence(state, operationId, normalizedRequest, provenNotApplied = false) {
  if (normalizedRequest?.replyKind) {
    const receipt = readIncomingReplyReceipt(state, operationId);
    if (!receipt) return { status: provenNotApplied ? "not-applied" : "unknown" };
    if (JSON.stringify(receipt.request) !== JSON.stringify(normalizedRequest)) {
      return { status: "unknown", reason: "Receipt ответного удара не совпадает с исходным запросом." };
    }
    return { status: "applied", receipt };
  }
  const receipt = readIncomingEventReceipt(state, operationId);
  if (!receipt) return { status: provenNotApplied ? "not-applied" : "unknown" };
  if (!incomingEventRequestsMatch(receipt.request, normalizedRequest)) {
    return { status: "unknown", reason: "Receipt не совпадает с исходным запросом." };
  }
  return { status: "applied", receipt };
}

export function captureIncomingOperation(active, draft) {
  return {
    session: active,
    draft,
    eventId: draft.eventId,
    owner: {
      characterId: active.owner.characterId,
      sessionGeneration: active.owner.sessionGeneration,
    },
  };
}

export function incomingOperationIsCurrent(captured) {
  const currentOwner = getSessionContext();
  return session === captured.session &&
    session?.incomingDraft === captured.draft &&
    captured.draft.eventId === captured.eventId &&
    session.owner.characterId === captured.owner.characterId &&
    session.owner.sessionGeneration === captured.owner.sessionGeneration &&
    currentOwner.characterId === captured.owner.characterId &&
    currentOwner.sessionGeneration === captured.owner.sessionGeneration &&
    isCurrentSession(captured.owner);
}

export function incomingRequestForDraft(draft) {
  const identity = {
    battleId: draft.battleId,
    eventId: draft.eventId,
    phaseAtOpen: draft.phaseAtOpen,
    ownTurnIdAtOpen: draft.ownTurnIdAtOpen,
    entryKind: draft.entryKind,
  };
  if (draft.stage === "damage") {
    return {
      kind: "direct-damage",
      damage: draft.rawDamage,
      ...identity,
    };
  }
  if (draft.stage === "deflect") {
    return {
      kind: "deflection",
      damage: draft.rawDamage,
      deflectRoll: draft.rawDeflectRoll,
      source: draft.source,
      catchChoice: draft.catchChoice,
      ...identity,
    };
  }
  if (draft.stage === "save-consequence") {
    const projection = projectSavingThrow(getState(), draft.saveDraft);
    return buildCompletedSaveRequest(identity, projection, draft.saveDraft);
  }
  if (draft.stage === "miss-response" && draft.outcome === "miss") {
    return {
      kind: "ebb-and-flow",
      mode: "dexterity-save",
      triggerConfirmed: true,
      ...identity,
    };
  }
  if (["reply-input", "reply-damage"].includes(draft.stage) && draft.replyDraft?.replyKind) {
    return {
      ...identity,
      replyKind: draft.replyDraft.replyKind,
      parentOperationId: draft.replyDraft.parentOperationId ?? null,
      parentSource: draft.replyDraft.parentSource ?? null,
      continuationId: draft.replyDraft.continuationId ?? null,
      trigger: draft.replyDraft.trigger ?? null,
      attack: { ...draft.replyDraft.attack },
      damageRolls: [...(draft.replyDraft.damageRolls ?? [])],
    };
  }
  return null;
}

function incomingPreviewFingerprint(draft, state) {
  const request = incomingRequestForDraft(draft);
  if (!request) return null;
  const preview = previewIncomingEvent(state, request);
  return stableIncomingPreview(preview);
}

export function stableIncomingPreview(preview) {
  return JSON.stringify(preview, (key, value) =>
    ["recordedAt", "appliedAt", "resolvedAt"].includes(key) ? undefined : value);
}

export function syncIncomingPreviewFingerprint(draft, state, requireConfirmation = false) {
  const fingerprint = incomingPreviewFingerprint(draft, state);
  if (requireConfirmation && draft.previewFingerprint &&
      fingerprint !== draft.previewFingerprint) {
    draft.previewConfirmationRequired = true;
  }
  draft.previewFingerprint = fingerprint;
  if (draft.replyDraft) {
    const request = incomingRequestForDraft(draft);
    const preview = request ? previewIncomingReply(state, request) : null;
    draft.replyDraft.previewFingerprint = preview?.ok ? JSON.stringify(preview) : null;
  }
  return fingerprint;
}

export function clearIncomingPending(draft, active) {
  delete draft.pendingOperationId;
  delete draft.pendingNormalizedRequest;
  delete draft.pendingReturnStage;
  active.appliedUnsaved = false;
}

export function syncSaveCompatibility(draft, state) {
  if (!draft.saveDraft || !["save-input", "save-consequence"].includes(draft.stage)) return;
  const projection = projectSavingThrow(state,
    draft.stage === "save-input" ? { ...draft.saveDraft, amendment: null } : draft.saveDraft);
  draft.rollDraft = {
    kind: "saving-throw",
    d20InputMode: draft.saveDraft.d20InputMode,
    ability: draft.saveDraft.ability,
    source: draft.saveDraft.source,
    rollMode: draft.saveDraft.rollMode,
    firstD20: draft.saveDraft.firstD20,
    secondD20: draft.saveDraft.secondD20,
    dc: draft.saveDraft.dc,
    amendment: draft.saveDraft.amendment,
    baseOutcome: projection.ok ? projection.baseOutcome : null,
    amendedOutcome: draft.saveDraft.amendment && projection.ok ? projection.finalOutcome : null,
    hasDamage: draft.saveDraft.hasDamage,
    damage: draft.saveDraft.damage,
    damageBasis: draft.saveDraft.damageBasis,
    effectProfile: draft.saveDraft.effectProfile,
  };
  draft.outcome = projection.ok ? projection.finalOutcome : null;
}
