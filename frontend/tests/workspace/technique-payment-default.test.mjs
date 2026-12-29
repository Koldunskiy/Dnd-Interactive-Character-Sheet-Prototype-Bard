import test from "node:test";
import assert from "node:assert/strict";
import {
  getState,
  getSessionContext,
  updateSessionState,
  updateState,
} from "../../scripts/state.js";
import { startBattle, beginOwnTurn } from "../../scripts/battle/transitions.js";
import {
  disposeWorkspaceOwner,
  getWorkspaceSessionForTests,
  openNormalAttack,
} from "../../scripts/workspace/controller.js";
import {
  FixtureForm,
  fireWorkspaceAction,
  fireWorkspaceInput,
  installWorkspaceFixture,
} from "../helpers/workspace-fixture.mjs";
import { MONK_TECHNIQUE_BY_ID } from "../../data/monk-techniques.js";
import { getDefaultStrikePaymentMode } from "../../scripts/workspace/technique-payment.js";

test("WP-F integration defaults, manual payment and technique changes", () => {
  const fixture = installWorkspaceFixture();
  try {
    updateSessionState(getSessionContext(), (draft) => {
      const started = startBattle(draft, { rawD20: "10" }, { id: "wp-f-battle" });
      if (!started.ok) throw new Error(started.reason);
      const turn = beginOwnTurn(draft, { id: "wp-f-turn" });
      if (!turn.ok) throw new Error(turn.reason);
      draft.monk.selectedTechniqueIds = [
        "ll-monk:empowered-strike",
        "ll-monk:stunning-strike",
      ];
      return draft;
    });

    assert.equal(openNormalAttack().ok, true);
    fixture.dialog.forms.attack = new FixtureForm("attack", {
      rollMode: "normal",
      firstD20: "14",
      secondD20: "",
      confirmSeparateAction: false,
    });
    fireWorkspaceAction(fixture.dialog, "attack-hit");
    fixture.dialog.forms.damage = new FixtureForm("damage", { damage1: "3" });
    fireWorkspaceAction(fixture.dialog, "submit-damage");
    fireWorkspaceAction(fixture.dialog, "open-strike");

    fireWorkspaceInput(fixture.dialog, "techniqueId", "ll-monk:stunning-strike", "text");
    let draft = getWorkspaceSessionForTests().rawInputsByStep[
      getWorkspaceSessionForTests().currentStepKey];
    assert.equal(draft.paymentMode, "practiced");
    assert.equal(draft.paymentModeExplicit, false);

    fireWorkspaceInput(fixture.dialog, "paymentMode", "ki", "text");
    draft = getWorkspaceSessionForTests().rawInputsByStep[
      getWorkspaceSessionForTests().currentStepKey];
    assert.equal(draft.paymentMode, "ki");
    assert.equal(draft.paymentModeExplicit, true);

    fireWorkspaceInput(fixture.dialog, "techniqueId", "ll-monk:empowered-strike", "text");
    draft = getWorkspaceSessionForTests().rawInputsByStep[
      getWorkspaceSessionForTests().currentStepKey];
    assert.equal(draft.paymentMode, "practiced");
    assert.equal(draft.paymentModeExplicit, false);
  } finally {
    disposeWorkspaceOwner(getSessionContext(), "test-cleanup");
    fixture.unsubscribe();
  }
});

test("WP-F reaction and projectile contexts default to Ki", () => {
  updateState((draft) => {
    draft.battleConsole.current = {
      id: "negative-battle",
      phase: "own-turn",
    };
    return draft;
  });
  const state = getState();
  const technique = MONK_TECHNIQUE_BY_ID.get("ll-monk:stunning-strike");

  assert.equal(getDefaultStrikePaymentMode({
    state,
    sequence: { kind: "reaction-unarmed" },
    attack: { profileId: "unarmed" },
    technique,
  }), "ki");
  assert.equal(getDefaultStrikePaymentMode({
    state,
    sequence: { kind: "returned-projectile" },
    attack: { profileId: "returnedProjectile" },
    technique,
  }), "ki");
});
