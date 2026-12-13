import test from "node:test";
import assert from "node:assert/strict";
import {
  disposeWorkspaceOwner,
  getWorkspaceSessionForTests,
  openNormalAttack,
} from "../../scripts/workspace/controller.js";
import { getSessionContext } from "../../scripts/state.js";
import {
  FixtureForm,
  fireWorkspaceAction,
  installWorkspaceFixture,
} from "../helpers/workspace-fixture.mjs";

function recordHit(fixture, roll) {
  fixture.dialog.forms.attack = new FixtureForm("attack", {
    rollMode: "normal",
    firstD20: roll,
    secondD20: "",
    confirmSeparateAction: roll === "1",
  });
  if (roll === "1") {
    fireWorkspaceAction(fixture.dialog, "attack-hit");
    fireWorkspaceAction(fixture.dialog, "attack-hit");
  } else {
    fireWorkspaceAction(fixture.dialog, "attack-hit");
  }
  fixture.dialog.forms.damage = new FixtureForm("damage", { damage1: "3" });
  fireWorkspaceAction(fixture.dialog, "submit-damage");
}

test("natural 1 hit exception keeps a recorded strike parent", () => {
  const fixture = installWorkspaceFixture();
  try {
    assert.equal(openNormalAttack().ok, true);
    recordHit(fixture, "1");
    const session = getWorkspaceSessionForTests();
    assert.equal(session.currentStep, "checkpoint");
    assert.ok(session.strikeParent);
    assert.equal(typeof session.strikeParent.sequenceId, "string");
    assert.equal(typeof session.strikeParent.attackId, "string");
  } finally {
    disposeWorkspaceOwner(getSessionContext(), "test-cleanup");
    fixture.unsubscribe();
  }
});

test("ordinary hit keeps the same recorded strike parent contract", () => {
  const fixture = installWorkspaceFixture();
  try {
    assert.equal(openNormalAttack().ok, true);
    recordHit(fixture, "14");
    const session = getWorkspaceSessionForTests();
    assert.equal(session.currentStep, "checkpoint");
    assert.ok(session.strikeParent);
    assert.equal(typeof session.strikeParent.sequenceId, "string");
    assert.equal(typeof session.strikeParent.attackId, "string");
  } finally {
    disposeWorkspaceOwner(getSessionContext(), "test-cleanup");
    fixture.unsubscribe();
  }
});
