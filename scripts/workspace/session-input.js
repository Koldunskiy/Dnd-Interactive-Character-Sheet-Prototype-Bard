import {
  SKILL_ID_META,
} from "../rules/core.js";
import {
  createIncomingEventDraft,
} from "../battle/incoming-event-draft.js";
import {
  getSaraRollBreakdown,
} from "../rolls/providers/sara-roll-breakdown.js";
import {
  getState,
} from "../state.js";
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

export function switchGenericToSavingThrow(commandSession, genericDraft) {
  let ability = null;
  const state = getState();
  if (["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"]
      .includes(genericDraft.id)) {
    ability = genericDraft.id;
  } else if (SKILL_ID_META && genericDraft.id in SKILL_ID_META) {
    const breakdown = getSaraRollBreakdown(state, "ability-check", genericDraft.id);
    ability = breakdown.ok ? breakdown.ability
      : SKILL_ID_META[genericDraft.id].ability;
  }
  if (!ability) ability = "strength";
  const saveDraft = createIncomingEventDraft(getState(), commandSession.owner, {
    saveContext: {
      ability,
      source: "unknown",
      entryKind: "standalone-save",
      d20InputMode: "selected",
      rollMode: "preselected",
    },
  });
  saveDraft.stage = "save-input";
  saveDraft.saveDraft.firstD20 = genericDraft.firstD20 ?? "";
  saveDraft.saveDraft.secondD20 = "";
  saveDraft.saveDraft.d20InputMode = "selected";
  saveDraft.saveDraft.rollMode = "preselected";
  commandSession.workspaceType = "incoming";
  commandSession.incomingDraft = saveDraft;
  commandSession.currentStep = "incoming";
  commandSession.currentStepKey = `incoming:${saveDraft.eventId}`;
  commandSession.rawInputsByStep = {};
  commandSession.operationIdsByIntent = {};
  commandSession.dirty = true;
  render();
}
