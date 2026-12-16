import {
  amendCharacterRoll,
  correctCharacterRollOutcome,
  recordAndAmendCharacterRoll,
  recordCharacterRoll,
  resolveCharacterRollConsequence,
} from "../rolls/roll-commands.js";
import {
  getWorkspaceHost,
} from "./host.js";
import {
  getSessionContext,
  getState,
} from "../state.js";
import { session, createId } from "./session-store.js";
import { stepKey } from "./session-helpers.js";
import { getCommandDescriptor } from "./command-descriptors.js";
import { render } from "./view.js";
import { parseForm } from "./session-input.js";
import { operationId, refreshWorkspaceOwnerRevision, requireOwner, setError } from "./attack-submit.js";

function getWhitelistedRollInput(values) {
  return {
    kind: values.kind,
    id: values.id,
    d20InputMode: values.d20InputMode,
    rollMode: values.rollMode,
    firstD20: values.firstD20,
    secondD20: values.secondD20,
    spellSaveSource: values.spellSaveSource === "spell" || values.spellSaveSource === true,
    advantageReason: typeof values.advantageReason === "string" ? values.advantageReason : "",
    disadvantageReason: typeof values.disadvantageReason === "string" ? values.disadvantageReason : "",
  };
}

function finishRollMutation(result) {
  session.submitting = false;
  if (result.status !== "applied") {
    setError(result.reason);
    render();
    return false;
  }
  refreshWorkspaceOwnerRevision();
  session.dirty = false;
  session.rollRecord = result.record;
  session.resultMessage = `${result.record.label}: к20 ${result.record.rawD20Rolls.join(" и ")}; итог ${result.record.total}.`;
  session.appliedUnsaved = result.persistence?.ok === false;
  session.status = session.appliedUnsaved ? "Применено, но не сохранено." : "";
  session.error = "";
  session.returnStep = "command-input";
  session.returnStepKey = stepKey("command-input", session.scenarioId);
  session.currentStep = "roll-result";
  session.currentStepKey = stepKey("roll-result", session.scenarioId);
  session.stepLabel = "Результат броска · исход и последствие";
  session.parentOperationId = session.operationIdsByIntent.lastRollOperation ?? null;
  render();
  return true;
}

function submitCharacterRoll(outcome) {
  if (!session || session.workspaceType !== "command" ||
      session.scenarioId !== "character-roll" || session.currentStep !== "command-input" ||
      session.submitting || session.appliedUnsaved ||
      !["success", "failure", "unknown"].includes(outcome)) return;
  if (!requireOwner()) {
    setError("stale-session");
    render();
    return;
  }
  const form = getWorkspaceHost()?.querySelector('[data-workspace-form="command"]');
  if (!form) return;
  const values = parseForm(form);
  session.rawInputsByStep[session.currentStepKey] = values;
  session.dirty = true;
  const currentCommand = getCommandDescriptor(getState(), "character-roll");
  if (!currentCommand?.availability.enabled) {
    setError(currentCommand?.availability.reasonRu || "Команда броска больше недоступна.");
    render();
    return;
  }
  session.submitting = true;
  const operation = operationId("record-character-roll");
  session.operationIdsByIntent.lastRollOperation = operation;
  const result = recordCharacterRoll(getWhitelistedRollInput(values), {
    owner: getSessionContext(),
    operationId: operation,
    outcome: outcome === "unknown" ? null : outcome,
    askForDamage: true,
  });
  finishRollMutation(result);
}

function submitRollWithAmendment(techniqueId) {
  if (!session || session.workspaceType !== "command" ||
      session.scenarioId !== "character-roll" || session.currentStep !== "command-input" ||
      session.submitting || session.appliedUnsaved) return;
  if (!requireOwner()) {
    setError("stale-session");
    render();
    return;
  }
  const form = getWorkspaceHost()?.querySelector('[data-workspace-form="command"]');
  if (!form) return;
  const values = parseForm(form);
  session.rawInputsByStep[session.currentStepKey] = values;
  session.dirty = true;
  session.submitting = true;
  const operation = operationId(`record-roll-${techniqueId}`);
  session.operationIdsByIntent.lastRollOperation = operation;
  const result = recordAndAmendCharacterRoll(
    getWhitelistedRollInput(values),
    techniqueId,
    {
      owner: getSessionContext(),
      operationId: operation,
      timingConfirmed: true,
    },
  );
  finishRollMutation(result);
}

export function submitRollOutcome(outcome) {
  if (session?.currentStep === "command-input" && session.scenarioId === "character-roll") {
    submitCharacterRoll(outcome);
    return;
  }
  const record = session?.rollRecord;
  if (!session || session.currentStep !== "roll-result" || !record ||
      (!session.correctingOutcome &&
        (record.manualOutcome != null || record.dcResult != null)) ||
      !["success", "failure"].includes(outcome) ||
      session.submitting || session.appliedUnsaved) return;
  if (!requireOwner()) {
    setError("stale-session");
    render();
    return;
  }
  session.submitting = true;
  const result = correctCharacterRollOutcome(record.id, outcome, {
    owner: getSessionContext(),
    operationId: createId("roll-outcome"),
  });
  session.submitting = false;
  if (result.status === "applied") session.correctingOutcome = false;
  updateRollResult(result);
}

export function submitRollConsequence(resolution) {
  const record = session?.rollRecord;
  if (!session || session.currentStep !== "roll-result" || !record ||
      session.submitting || session.appliedUnsaved) return;
  if (!requireOwner()) {
    setError("stale-session");
    render();
    return;
  }
  let input = null;
  if (["apply-to-character", "tracked-elsewhere"].includes(resolution) &&
      record.consequence?.status === "awaiting-damage-input") {
    const form = getWorkspaceHost()?.querySelector('[data-workspace-form="roll-consequence"]');
    if (!form) {
      setError("Форма оценки урона больше не открыта.");
      render();
      return;
    }
    input = parseForm(form);
    session.rawInputsByStep[session.currentStepKey] = input;
  }
  session.submitting = true;
  const result = resolveCharacterRollConsequence(
    record.id,
    resolution,
    input,
    {
      owner: getSessionContext(),
      operationId: operationId(`roll-consequence-${record.id}-${resolution}`),
    },
  );
  session.submitting = false;
  updateRollResult(result);
}

function updateRollResult(result) {
  if (result.status !== "applied") {
    session.submitting = false;
    setError(result.reason);
    render();
    return;
  }
  refreshWorkspaceOwnerRevision();
  session.submitting = false;
  session.rollRecord = result.record;
  session.dirty = false;
  session.resultMessage = `${result.record.label}: к20 ${result.record.rawD20Rolls.join(" и ")}; итог ${result.record.total}` +
    (result.record.dc == null ? "" : ` против СЛ ${result.record.dc}: ${result.record.dcResult ? "успех" : "провал"}.`);
  session.appliedUnsaved = result.persistence?.ok === false;
  session.error = "";
  session.status = session.appliedUnsaved ? "Применено, но не сохранено." : "";
  session.error = "";
  render();
}

export function applyRollAmendment(techniqueId) {
  if (!session || session.appliedUnsaved) return;
  if (!requireOwner()) {
    setError("stale-session");
    render();
    return;
  }
  if (!session.rollRecord && session.currentStep === "command-input") {
    submitRollWithAmendment(techniqueId);
    return;
  }
  if (!session.rollRecord || session.submitting) return;
  session.submitting = true;
  updateRollResult(amendCharacterRoll(session.rollRecord.id, techniqueId, {
    owner: getSessionContext(),
    operationId: operationId(`amend-roll-${techniqueId}`),
  }));
  session.submitting = false;
}

export function submitRollFollowup() {
  if (!session?.rollRecord || session.appliedUnsaved || !requireOwner()) return;
  const form = getWorkspaceHost()?.querySelector('[data-workspace-form="roll-followup"]');
  if (!form) return;
  const values = parseForm(form);
  const record = session.rollRecord;
  const result = record.consequence?.status === "awaiting-outcome"
    ? correctCharacterRollOutcome(record.id, values.outcome, {
      owner: getSessionContext(),
      operationId: operationId(`legacy-roll-outcome-${values.outcome}`),
    })
    : record.consequence?.status === "pending"
      ? resolveCharacterRollConsequence(record.id, values.resolution, null, {
        owner: getSessionContext(),
        operationId: operationId(`legacy-roll-consequence-${values.resolution}`),
      })
      : { status: "rejected", reason: "Последствие уже разрешено или больше не ожидается." };
  updateRollResult(result);
}
