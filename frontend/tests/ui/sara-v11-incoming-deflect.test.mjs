import test from "node:test";
import assert from "node:assert/strict";
import { sara } from "../../data/sara.js";
import { renderIncomingWorkspace } from "../../scripts/render/render-incoming-workspace.js";
import { createIncomingEventDraft } from "../../scripts/battle/incoming-event-draft.js";

const OWNER = { characterId: "sara-velaris", sessionGeneration: 1 };
const DEFLECTS = ["ll-monk:deflect-strike", "ll-monk:deflect-missile"];

function markup({ source, stage, reactionUsed = false, ki = 17, deflects = true }) {
  const state = structuredClone(sara);
  state.battleConsole = { current: { id: "b-test", phase: "waiting", ownTurnId: null } };
  state.ui.turn.reactionUsed = reactionUsed;
  state.combat.ki.current = ki;
  const base = (state.monk.selectedTechniqueIds ?? []).filter((id) => !DEFLECTS.includes(id));
  state.monk.selectedTechniqueIds = deflects ? [...base, ...DEFLECTS] : base;
  if (!deflects && Array.isArray(state.monk.ordinaryTechniqueIds)) {
    state.monk.ordinaryTechniqueIds = state.monk.ordinaryTechniqueIds
      .filter((id) => !DEFLECTS.includes(id));
  }
  const draft = createIncomingEventDraft(state, OWNER, { source });
  draft.stage = stage;
  const view = renderIncomingWorkspace({ incomingDraft: draft, owner: OWNER }, state);
  return typeof view === "string" ? view
    : `${view.header ?? ""}${view.body ?? ""}${view.footer ?? ""}`;
}

const DISABLED = /<button[^>]*data-workspace-action="incoming-open-deflect"[^>]*\bdisabled/;
const ENABLED = /<button(?![^>]*\bdisabled)[^>]*data-workspace-action="incoming-open-deflect"/;

test("P4a deflect is shown disabled with a reason when the reaction is used", () => {
  const html = markup({ source: "melee", stage: "damage", reactionUsed: true });
  assert.match(html, DISABLED);
  assert.match(html, /Реакция уже использована в этом ходу\./);
});

test("P4a melee deflect needs Ki, projectile deflect does not", () => {
  const melee = markup({ source: "melee", stage: "damage", ki: 0 });
  assert.match(melee, DISABLED);
  assert.match(melee, /Недостаточно ци\./);
  const projectile = markup({ source: "projectile", stage: "damage", ki: 0 });
  assert.match(projectile, ENABLED);
  assert.doesNotMatch(projectile, /Недостаточно ци\./);
});

test("P4a deflect is available normally and absent when not selected or for spells", () => {
  assert.match(markup({ source: "melee", stage: "damage" }), ENABLED);
  assert.doesNotMatch(
    markup({ source: "melee", stage: "damage", deflects: false }),
    /incoming-open-deflect/,
  );
  assert.doesNotMatch(markup({ source: "spell", stage: "damage" }), /incoming-open-deflect/);
});

test("P4a miss-response shows the large target hint only for melee", () => {
  const melee = markup({ source: "melee", stage: "miss-response" });
  assert.match(melee, /Если цель крупнее вас, спасбросок Ловкости она совершает с преимуществом\./);
  assert.match(melee, /incoming-ebb-save/);
  assert.match(melee, /incoming-ebb-unarmed/);
  for (const source of ["projectile", "spell"]) {
    assert.doesNotMatch(
      markup({ source, stage: "miss-response" }), /крупнее вас/);
  }
});
