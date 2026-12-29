import { session } from "./session-store.js";
import { render } from "./view.js";

export function getStepDraft() {
  session.rawInputsByStep[session.currentStepKey] ??= {};
  return session.rawInputsByStep[session.currentStepKey];
}

export function parseForm(form) {
  const values = {};
  for (const control of form.elements) {
    if (!control.name) continue;
    if (control.type === "radio" && !control.checked) continue;
    values[control.name] = control.dataset?.number === "true"
      ? (control.value === "" ? 0 : Number(control.value))
      : control.value;
  }
  return values;
}

export function invalidateSaveDecision(saveDraft) {
  saveDraft.amendment = null;
  saveDraft.baseOutcomeMode = "auto";
  saveDraft.baseManualOutcome = null;
  saveDraft.finalOutcomeMode = "auto";
  saveDraft.finalManualOutcome = null;
}

