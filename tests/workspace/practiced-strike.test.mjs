import test from "node:test";
import assert from "node:assert/strict";
import { sara } from "../../data/sara.js";
import { MONK_TECHNIQUE_BY_ID } from "../../data/monk-techniques.js";
import {
  getState, getSessionContext, updateSessionState,
} from "../../scripts/state.js";
import { startBattle, beginOwnTurn } from "../../scripts/battle/transitions.js";
import {
  disposeWorkspaceOwner, openNormalAttack,
} from "../../scripts/workspace/controller.js";
import {
  FixtureForm, fireWorkspaceAction, installWorkspaceFixture,
} from "../helpers/workspace-fixture.mjs";
import { getDefaultStrikePaymentMode } from "../../scripts/workspace/technique-payment.js";
import { techniqueUnavailableReason } from "../../scripts/workspace/strike-choices.js";

const STRIKES = [
  "ll-monk:empowered-strike", "ll-monk:stunning-strike",
  "ll-monk:crippling-strike", "ll-monk:slowing-strike",
];

function context(mutate = () => {}) {
  const state = structuredClone(sara);
  state.battleConsole = { current: { phase: "own-turn" } };
  const sequence = { kind: "attack-action" };
  const attack = { profileId: "unarmed" };
  mutate({ state, sequence, attack });
  return { state, sequence, attack };
}

test("P2 each Sara strike technique defaults to practiced payment on an unarmed own-turn hit", () => {
  for (const id of STRIKES) {
    const { state, sequence, attack } = context();
    assert.equal(state.combat.practiced.current, 4);
    assert.equal(getDefaultStrikePaymentMode({
      state, sequence, attack, technique: MONK_TECHNIQUE_BY_ID.get(id),
    }), "practiced", id);
  }
});

test("P2 practiced availability reasons are derived from attack and phase, Ki stays available", () => {
  const technique = MONK_TECHNIQUE_BY_ID.get("ll-monk:stunning-strike");
  const reason = (ctx, mode = "practiced", tech = technique) =>
    techniqueUnavailableReason(ctx.state, ctx.sequence, ctx.attack, tech, mode);

  assert.equal(reason(context()), "");

  const used = context(({ state }) => { state.monk.techniqueRuntime.practicedUsedThisTurn = true; });
  assert.equal(reason(used), "Отработанный удар уже использован в этом ходу.");
  assert.equal(reason(used, "ki"), "");

  const zero = context(({ state }) => { state.combat.practiced.current = 0; });
  assert.equal(reason(zero), "Нет применений отработанного удара.");
  assert.equal(reason(zero, "ki"), "");

  const waiting = context(({ state }) => { state.battleConsole.current.phase = "waiting"; });
  assert.equal(reason(waiting), "Отработанное применение доступно только в свой ход.");
  assert.equal(reason(waiting, "ki"), "");

  const reaction = context(({ sequence }) => { sequence.kind = "reaction-unarmed"; });
  assert.equal(reason(reaction), "Отработанное применение доступно только в свой ход.");

  const weapon = context(({ attack }) => {
    attack.profileId = "weapon";
    attack.profileSnapshot = { attackKind: "weapon", melee: true, martialArtsEligible: true };
  });
  assert.equal(reason(weapon), "Отработанное применение доступно только после безоружного попадания.");
  assert.equal(reason(weapon, "ki"), "");

  assert.equal(
    reason(context(), "practiced", MONK_TECHNIQUE_BY_ID.get("ll-monk:crushing-strike")),
    "Эта техника не подходит для отработанного применения.",
  );
});

test("P2 once-per-turn limit stays per technique", () => {
  const ctx = context(({ state }) => {
    state.monk.techniqueRuntime["ll-monk:stunning-strike"] = { usedThisTurn: true };
  });
  const call = (id, mode) => techniqueUnavailableReason(
    ctx.state, ctx.sequence, ctx.attack, MONK_TECHNIQUE_BY_ID.get(id), mode);
  assert.equal(call("ll-monk:stunning-strike", "ki"), "Уже применена в этом ходу.");
  assert.equal(call("ll-monk:stunning-strike", "practiced"), "Уже применена в этом ходу.");
  assert.equal(call("ll-monk:empowered-strike", "practiced"), "");
});

test("P2 attack-submit pays a practiced strike without practicedConditions", () => {
  const fixture = installWorkspaceFixture();
  try {
    updateSessionState(getSessionContext(), (draft) => {
      const started = startBattle(draft, { rawD20: "10" }, { id: "p2-battle" });
      if (!started.ok) throw new Error(started.reason);
      const turn = beginOwnTurn(draft, { id: "p2-turn" });
      if (!turn.ok) throw new Error(turn.reason);
      draft.monk.selectedTechniqueIds = ["ll-monk:stunning-strike"];
      return draft;
    });
    const before = structuredClone(getState().combat);
    assert.equal(openNormalAttack().ok, true);
    fixture.dialog.forms.attack = new FixtureForm("attack", {
      rollMode: "normal", firstD20: "14", secondD20: "", confirmSeparateAction: false,
    });
    fireWorkspaceAction(fixture.dialog, "attack-hit");
    fixture.dialog.forms.damage = new FixtureForm("damage", { damage1: "3" });
    fireWorkspaceAction(fixture.dialog, "submit-damage");
    fireWorkspaceAction(fixture.dialog, "open-strike");
    fixture.dialog.forms.strike = new FixtureForm("strike", {
      techniqueId: "ll-monk:stunning-strike", paymentMode: "practiced",
    });
    fireWorkspaceAction(fixture.dialog, "apply-strike");
    const after = getState();
    assert.equal(after.combat.practiced.current, before.practiced.current - 1);
    assert.equal(after.combat.ki.current, before.ki.current);
    assert.equal(after.monk.techniqueRuntime.practicedUsedThisTurn, true);
  } finally {
    disposeWorkspaceOwner(getSessionContext(), "test-cleanup");
    fixture.unsubscribe();
  }
});
