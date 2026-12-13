import test from "node:test";
import assert from "node:assert/strict";
import { getSessionContext, getState, updateState } from "../../scripts/state.js";
import {
  disposeWorkspaceOwner,
  getWorkspaceSessionForTests,
  openSaraBattleCommand,
} from "../../scripts/workspace/controller.js";
import {
  FixtureForm,
  fireWorkspaceAction,
  fireWorkspaceActionStrict,
  fireWorkspaceInput,
  fireWorkspacePick,
  installWorkspaceFixture,
} from "../helpers/workspace-fixture.mjs";

test("profile character-roll close and record preserve profile tab and scroll context", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture();
  try {
    const page = globalThis.document.querySelector(".page");
    page.dataset.activeTab = "profile";
    globalThis.window.scrollY = 420;

    assert.equal(openSaraBattleCommand("character-roll", null, {
      rollPreset: { kind: "ability-check", id: "wisdom" },
    }).ok, true);
    assert.equal(page.dataset.activeTab, "profile");
    assert.equal(globalThis.window.scrollY, 420);

    fireWorkspaceAction(dialog, "close");
    fireWorkspaceAction(dialog, "confirm-close");
    assert.equal(page.dataset.activeTab, "profile");
    assert.equal(globalThis.window.scrollY, 420);

    page.dataset.activeTab = "melee";
    globalThis.window.scrollY = 180;
    assert.equal(openSaraBattleCommand("character-roll", null, {
      battleQuickEntry: true,
      rollPreset: { kind: "ability-check", id: "perception" },
    }).ok, true);
    assert.equal(page.dataset.activeTab, "melee");
    assert.equal(globalThis.window.scrollY, 180);
    fireWorkspaceAction(dialog, "close");
    fireWorkspaceAction(dialog, "confirm-close");
    assert.equal(page.dataset.activeTab, "melee");
    assert.equal(globalThis.window.scrollY, 180);
  } finally {
    disposeWorkspaceOwner(getSessionContext(), "test-cleanup");
    unsubscribe();
  }
});

test("external healing and currency apply buttons follow preview inputs", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture();
  updateState((draft) => {
    draft.combat.hp.current = 90;
    return draft;
  });

  assert.equal(openSaraBattleCommand("external-healing").ok, true);
  let apply = dialog.footer.querySelector('[data-workspace-action="apply-command"]');
  assert.equal(apply.disabled, false);

  fireWorkspaceInput(dialog, "amount", "12");
  apply = dialog.footer.querySelector('[data-workspace-action="apply-command"]');
  assert.equal(getWorkspaceSessionForTests().rawInputsByStep[getWorkspaceSessionForTests().currentStepKey].amount, "12");
  assert.equal(apply.disabled, false);
  assert.doesNotMatch(dialog.innerHTML, /data-workspace-field="source"|Источник \(необязательно\)/);

  fireWorkspaceInput(dialog, "amount", "");
  apply = dialog.footer.querySelector('[data-workspace-action="apply-command"]');
  assert.equal(apply.disabled, false);
  fireWorkspaceInput(dialog, "amount", "12");
  apply = dialog.footer.querySelector('[data-workspace-action="apply-command"]');
  assert.equal(apply.disabled, false);

  disposeWorkspaceOwner(getSessionContext(), "test-next");
  assert.equal(openSaraBattleCommand("currency-editor").ok, true);
  apply = dialog.footer.querySelector('[data-workspace-action="apply-command"]');
  assert.equal(apply.disabled, false);

  fireWorkspaceInput(dialog, "amount-gp", "");
  apply = dialog.footer.querySelector('[data-workspace-action="apply-command"]');
  assert.equal(apply.disabled, true);
  fireWorkspaceInput(dialog, "amount-gp", "15");
  apply = dialog.footer.querySelector('[data-workspace-action="apply-command"]');
  assert.equal(apply.disabled, false);

  fireWorkspaceInput(dialog, "mode", "subtract");
  fireWorkspaceInput(dialog, "amount-gp", "20");
  apply = dialog.footer.querySelector('[data-workspace-action="apply-command"]');
  assert.equal(apply.disabled, true);
  fireWorkspaceInput(dialog, "amount-gp", "5");
  apply = dialog.footer.querySelector('[data-workspace-action="apply-command"]');
  assert.equal(apply.disabled, false);
  fireWorkspaceActionStrict(dialog, "apply-command", { apply: true });

  unsubscribe();
});

test("P3 die pickers keep character-roll DOM identity and radio drafts", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture();
  assert.equal(openSaraBattleCommand("character-roll").ok, true);
  const first = dialog.body.querySelector('input[name="firstD20"]');
  assert.ok(first);
  assert.equal(first.type, "radio");

  fireWorkspacePick(dialog, "firstD20", "12");
  const sameFirst = dialog.body.querySelector('input[name="firstD20"]');
  assert.equal(sameFirst, first);
  assert.equal(getWorkspaceSessionForTests().rawInputsByStep[
    getWorkspaceSessionForTests().currentStepKey
  ].firstD20, "12");

  disposeWorkspaceOwner(getSessionContext(), "test-complete");
  unsubscribe();
});

test("P5 battle quick Roll uses choices while profile preset keeps select controls", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture();

  assert.equal(openSaraBattleCommand("character-roll", null, {
    rollPreset: {},
    battleQuickEntry: true,
  }).ok, true);
  assert.equal(getWorkspaceSessionForTests().battleQuickRollEntry, true);
  assert.match(dialog.body.innerHTML, /data-choice-group="kind"/);
  assert.match(dialog.body.innerHTML, /<details class="roll-skill-picker"><summary>Навыки<\/summary>[\s\S]*data-choice-group="id"/);
  assert.match(dialog.body.innerHTML, /<summary>Навыки<\/summary>[\s\S]*data-choice-group="id"/);
  assert.match(dialog.body.innerHTML, /choice-group--grid[\s\S]*--choice-columns:3/);
  assert.match(dialog.body.innerHTML, /choice-group--grid[\s\S]*--choice-columns:2/);
  assert.doesNotMatch(dialog.body.innerHTML, /<select[^>]*name="kind"|<select[^>]*name="id"/);

  disposeWorkspaceOwner(getSessionContext(), "test-profile-preset");
  assert.equal(openSaraBattleCommand("character-roll", null, {
    rollPreset: { kind: "ability-check", id: "persuasion" },
  }).ok, true);
  assert.match(dialog.body.innerHTML, /class="workspace-roll-change"/);
  assert.match(dialog.body.innerHTML, /<select[^>]*name="kind"/);
  assert.match(dialog.body.innerHTML, /<select[^>]*name="id"/);
  assert.doesNotMatch(dialog.body.innerHTML, /data-choice-group="kind"|data-choice-group="id"/);

  disposeWorkspaceOwner(getSessionContext(), "test-complete");
  unsubscribe();
});

test("external healing route opens, previews, commits, and reports without Ki", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture();
  updateState((draft) => {
    draft.combat.hp.current = 90;
    return draft;
  });
  const hpBefore = getState().combat.hp.current;
  assert.equal(openSaraBattleCommand("external-healing").ok, true);
  dialog.forms.command = new FixtureForm("command", { amount: "" });
  fireWorkspaceInput(dialog, "amount", "12");
  fireWorkspaceActionStrict(dialog, "apply-command", { apply: true });
  const session = getWorkspaceSessionForTests();
  assert.equal(getState().combat.hp.current, hpBefore + 12);
  assert.match(session.resultMessage, /Получено лечения: 12/);
  assert.match(session.resultMessage, /Восстановлено: 12 ХП/);
  assert.doesNotMatch(session.resultMessage, /ци|undefined|NaN/);
  assert.doesNotMatch(session.resultMessage, /Источник:/);
  unsubscribe();
});

test("currency workspace preserves flat drafts and separate mode values", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture();
  assert.equal(openSaraBattleCommand("currency-editor").ok, true);
  let session = getWorkspaceSessionForTests();
  assert.equal(session.rawInputsByStep[session.currentStepKey]["amount-gp"], "15");
  assert.match(dialog.body.innerHTML, /name="amount-gp"/);
  assert.match(dialog.body.innerHTML, /value="15"/);
  fireWorkspaceInput(dialog, "amount-gp", "5");
  session = getWorkspaceSessionForTests();
  assert.equal(session.rawInputsByStep[session.currentStepKey]["amount-gp"], "5");
  fireWorkspaceInput(dialog, "mode", "add");
  session = getWorkspaceSessionForTests();
  assert.equal(session.rawInputsByStep[session.currentStepKey]["amount-gp"], "0");
  fireWorkspaceInput(dialog, "amount-gp", "7");
  fireWorkspaceInput(dialog, "mode", "set");
  session = getWorkspaceSessionForTests();
  assert.equal(session.rawInputsByStep[session.currentStepKey]["amount-gp"], "5");
  unsubscribe();
});

test("shared workspace applies battle commands, explicit roll outcomes, and save consequences", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture();

  const flurry = openSaraBattleCommand("flurry");
  assert.equal(flurry.ok, true);
  const kiBeforeFlurry = getState().combat.ki.current;
  const revisionBeforeFlurry = getSessionContext().stateRevision;
  dialog.forms.command = new FixtureForm("command", {});
  fireWorkspaceAction(dialog, "apply-command");

  const sequenceId = getWorkspaceSessionForTests().sequenceId;
  const sequence = getState().monk.combatAssistant.activeSequences.find((entry) =>
    entry.id === sequenceId);
  assert.equal(getWorkspaceSessionForTests().workspaceType, "attack");
  assert.equal(getWorkspaceSessionForTests().sequenceKind, "flurry");
  assert.equal(getWorkspaceSessionForTests().currentStep, "attack-input");
  assert.equal(sequence, undefined);
  assert.equal(getSessionContext().stateRevision, revisionBeforeFlurry);
  assert.equal(getState().combat.ki.current, kiBeforeFlurry);
  assert.equal(getState().ui.turn.bonusActionUsed, false);
  assert.equal(getState().ui.turn.actionUsed, false);
  disposeWorkspaceOwner(getSessionContext(), "test-complete");

  const dash = openSaraBattleCommand("dash");
  assert.equal(dash.ok, true);
  const kiBeforeDash = getState().combat.ki.current;
  dialog.forms.command = new FixtureForm("command", { confirmed: true });
  fireWorkspaceAction(dialog, "apply-command");

  assert.equal(getState().ui.turn.actionUsed, true);
  assert.equal(getState().ui.turn.bonusActionUsed, false);
  assert.equal(getState().combat.ki.current, kiBeforeDash);
  assert.match(getState().monk.combatAssistant.recentlyCompletedSummaries.at(-1).reminder, /расстояние определяется за столом/);
  disposeWorkspaceOwner(getSessionContext(), "test-complete");

  const correction = openSaraBattleCommand("resource-correction");
  assert.equal(correction.ok, true);
  dialog.forms.command = new FixtureForm("command", { resourceId: "ki", value: "7" });
  fireWorkspaceAction(dialog, "apply-command");
  assert.equal(getState().combat.ki.current, 7);
  assert.match(getWorkspaceSessionForTests().resultMessage, /Ци:/);
  disposeWorkspaceOwner(getSessionContext(), "test-complete");

  const roll = openSaraBattleCommand("character-roll");
  assert.equal(roll.ok, true);
  dialog.forms.command = new FixtureForm("command", {
    kind: "ability-check",
    id: "athletics",
    rollMode: "normal",
    firstD20: "12",
    secondD20: "",
    dc: "16",
    incomingDamage: "",
    consequenceProfile: "none",
    spellSaveSource: false,
    advantageReason: "",
    disadvantageReason: "",
  });
  fireWorkspaceAction(dialog, "record-roll", { rollOutcome: "success" });
  const record = getState().characterRolls.records.at(-1);
  assert.equal(record.skillId, "athletics");
  assert.equal(record.chosenD20, 12);
  assert.equal(record.dc, null);
  assert.equal(record.manualOutcome, "success");
  assert.equal(getWorkspaceSessionForTests().currentStep, "roll-result");
  assert.equal(getState().ui.turn.actionUsed, true);

  disposeWorkspaceOwner(getSessionContext(), "test-complete");
  assert.equal(openSaraBattleCommand("character-roll").ok, true);
  dialog.forms.command = new FixtureForm("command", {
    kind: "saving-throw",
    id: "dexterity",
    rollMode: "normal",
    firstD20: "5",
    secondD20: "",
    dc: "18",
    incomingDamage: "99",
    consequenceProfile: "save-half",
    spellSaveSource: false,
    advantageReason: "",
    disadvantageReason: "",
  });
  fireWorkspaceAction(dialog, "record-roll", { rollOutcome: "failure" });
  assert.ok(getState().characterRolls, getWorkspaceSessionForTests()?.error);
  const saveRecord = getState().characterRolls.records.at(-1);
  assert.equal(saveRecord.dc, null);
  assert.equal(saveRecord.incomingDamage, null);
  assert.equal(saveRecord.consequence.status, "awaiting-damage-decision");

  fireWorkspaceAction(dialog, "roll-has-damage");
  dialog.forms.rollConsequence = new FixtureForm("roll-consequence", {
    damage: "9",
    damageBasis: "full-effect",
    effectProfile: "save-half",
  });
  const hpBefore = getState().combat.hp.current;
  fireWorkspaceAction(dialog, "roll-apply-consequence");
  const resolved = getState().characterRolls.records.at(-1);
  assert.equal(resolved.consequence.finalDamage, 4);
  assert.equal(resolved.consequence.evasionUsed, true);
  assert.equal(getState().combat.hp.current, hpBefore - 4);
  assert.equal(getWorkspaceSessionForTests().currentStep, "roll-result");

  disposeWorkspaceOwner(getSessionContext(), "test-complete");
  unsubscribe();
});
