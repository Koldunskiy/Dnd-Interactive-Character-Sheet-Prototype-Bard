import test from "node:test";
import assert from "node:assert/strict";

import {
  FixtureForm,
  installWorkspaceFixture,
  fireWorkspaceInput,
  fireWorkspaceAction,
} from "../helpers/workspace-fixture.mjs";
import {
  getWorkspaceSessions,
  getWorkspaceSessionForTests,
  openSaraBattleCommand,
} from "../../scripts/workspace/controller.js";
import { getState } from "../../scripts/state.js";
import { suspendCurrentSession } from "../../scripts/workspace/session-helpers.js";
import { restoreParentSession } from "../../scripts/workspace/view.js";

test("A1 no preset opens character-roll roll-pick with only kind and id draft fields", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  try {
    assert.equal(openSaraBattleCommand("character-roll").ok, true);
    const session = getWorkspaceSessionForTests();
    assert.equal(session.currentStep, "roll-pick");
    assert.equal(session.pickTab, "check");
    assert.equal(session.fromPick, false);
    assert.deepEqual(Object.keys(session.rawInputsByStep[session.currentStepKey]).sort(), ["id", "kind"]);
    assert.doesNotMatch(JSON.stringify(session.rawInputsByStep), /rollTab/);
    assert.match(dialog.body.innerHTML, /data-choice-group="rollTab"/);
    assert.match(dialog.body.innerHTML, /data-choice-group="id"/);
    assert.doesNotMatch(dialog.body.innerHTML, /name="firstD20"/);
  } finally {
    unsubscribe();
  }
});

test("A2 real preset opens command-input without roll-pick lists and without Back", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  try {
    assert.equal(openSaraBattleCommand("character-roll", null, {
      rollPreset: { kind: "ability-check", id: "athletics" },
    }).ok, true);
    const session = getWorkspaceSessionForTests();
    assert.equal(session.currentStep, "command-input");
    assert.equal(session.pickTab, "skill");
    assert.equal(session.fromPick, false);
    assert.equal(session.rollPresetLocked, true);
    assert.doesNotMatch(dialog.body.innerHTML, /data-choice-group="rollTab"|data-choice-group="id"/);
    assert.match(dialog.header.innerHTML, /Атлетика/);
    assert.match(dialog.header.innerHTML, /Навык/);
    assert.doesNotMatch(dialog.header.innerHTML, /Назад/);
  } finally {
    unsubscribe();
  }
});

test("A3 preset.placeholder opens roll-pick and initializes save tab from kind", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  try {
    assert.equal(openSaraBattleCommand("character-roll", null, {
      rollPreset: { placeholder: true, kind: "saving-throw", id: "wisdom" },
    }).ok, true);
    const session = getWorkspaceSessionForTests();
    assert.equal(session.currentStep, "roll-pick");
    assert.equal(session.pickTab, "save");
    assert.equal(session.rawInputsByStep[session.currentStepKey].kind, "saving-throw");
    assert.equal(session.rawInputsByStep[session.currentStepKey].id, "wisdom");
  } finally {
    unsubscribe();
  }
});

test("A4 options.placeholder opens roll-pick and maps kind to check or save", () => {
  const checkFixture = installWorkspaceFixture({ embeddedHost: true });
  try {
    assert.equal(openSaraBattleCommand("character-roll", null, {
      placeholder: true,
      rollPreset: { kind: "ability-check", id: "strength" },
    }).ok, true);
    let session = getWorkspaceSessionForTests();
    assert.equal(session.currentStep, "roll-pick");
    assert.equal(session.pickTab, "check");
  } finally {
    checkFixture.unsubscribe();
  }

  const saveFixture = installWorkspaceFixture({ embeddedHost: true });
  try {
    assert.equal(openSaraBattleCommand("character-roll", null, {
      placeholder: true,
      rollPreset: { kind: "saving-throw", id: "wisdom" },
    }).ok, true);
    const session = getWorkspaceSessionForTests();
    assert.equal(session.currentStep, "roll-pick");
    assert.equal(session.pickTab, "save");
  } finally {
    saveFixture.unsubscribe();
  }
});

test("A5 tapping roll-pick id enters command-input with fromPick and kind/id", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  try {
    assert.equal(openSaraBattleCommand("character-roll").ok, true);
    fireWorkspaceInput(dialog, "id", "strength", "radio");
    const session = getWorkspaceSessionForTests();
    assert.equal(session.currentStep, "command-input");
    assert.equal(session.currentStepKey, "command-input:character-roll");
    assert.equal(session.fromPick, true);
    assert.equal(session.rollPresetLocked, false);
    const draft = session.rawInputsByStep[session.currentStepKey];
    assert.equal(draft.kind, "ability-check");
    assert.equal(draft.id, "strength");
    assert.doesNotMatch(dialog.body.innerHTML, /data-choice-group="rollTab"|data-choice-group="id"/);
  } finally {
    unsubscribe();
  }
});

test("A6 Back from picked roll returns to roll-pick without state mutation and keeps id", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  try {
    assert.equal(openSaraBattleCommand("character-roll").ok, true);
    fireWorkspaceInput(dialog, "rollTab", "skill", "radio");
    fireWorkspaceInput(dialog, "id", "athletics", "radio");
    const before = structuredClone(getState());
    fireWorkspaceAction(dialog, "back");
    const session = getWorkspaceSessionForTests();
    assert.equal(session.currentStep, "roll-pick");
    assert.equal(session.pickTab, "skill");
    assert.equal(session.fromPick, false);
    assert.equal(session.dirty, true);
    assert.equal(session.rawInputsByStep[session.currentStepKey].kind, "ability-check");
    assert.equal(session.rawInputsByStep[session.currentStepKey].id, "athletics");
    assert.doesNotMatch(JSON.stringify(session.rawInputsByStep), /rollTab/);
    assert.deepEqual(getState(), before);
  } finally {
    unsubscribe();
  }
});

test("A7 navigation is roll-pick Close, from-pick Back+Close, preset Close, roll-result Close", () => {
  const pickFixture = installWorkspaceFixture({ embeddedHost: true });
  try {
    assert.equal(openSaraBattleCommand("character-roll").ok, true);
    assert.match(pickFixture.dialog.header.innerHTML, /Закрыть/);
    assert.doesNotMatch(pickFixture.dialog.header.innerHTML, /Назад/);
  } finally {
    pickFixture.unsubscribe();
  }

  const pickedFixture = installWorkspaceFixture({ embeddedHost: true });
  try {
    assert.equal(openSaraBattleCommand("character-roll").ok, true);
    fireWorkspaceInput(pickedFixture.dialog, "id", "strength", "radio");
    assert.match(pickedFixture.dialog.header.innerHTML, /Назад/);
    assert.match(pickedFixture.dialog.header.innerHTML, /Закрыть/);
  } finally {
    pickedFixture.unsubscribe();
  }

  const presetFixture = installWorkspaceFixture({ embeddedHost: true });
  try {
    assert.equal(openSaraBattleCommand("character-roll", null, {
      rollPreset: { kind: "ability-check", id: "strength" },
    }).ok, true);
    assert.doesNotMatch(presetFixture.dialog.header.innerHTML, /Назад/);
    assert.match(presetFixture.dialog.header.innerHTML, /Закрыть/);
  } finally {
    presetFixture.unsubscribe();
  }

  const resultFixture = installWorkspaceFixture({ embeddedHost: true });
  try {
    assert.equal(openSaraBattleCommand("character-roll", null, {
      rollPreset: { kind: "ability-check", id: "strength" },
    }).ok, true);
    resultFixture.dialog.forms.command = new FixtureForm("command", {
      kind: "ability-check",
      id: "strength",
      d20InputMode: "selected",
      rollMode: "preselected",
      firstD20: "12",
      secondD20: "",
    });
    fireWorkspaceAction(resultFixture.dialog, "record-roll", { rollOutcome: "unknown" });
    assert.equal(getWorkspaceSessionForTests().currentStep, "roll-result");
    assert.doesNotMatch(resultFixture.dialog.header.innerHTML, /Назад/);
    assert.match(resultFixture.dialog.header.innerHTML, /Закрыть/);
  } finally {
    resultFixture.unsubscribe();
  }
});

test("A8 existing roll-pick switches to command-input for real preset without duplicate error", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  try {
    assert.equal(openSaraBattleCommand("character-roll").ok, true);
    assert.equal(openSaraBattleCommand("character-roll", null, {
      rollPreset: { kind: "saving-throw", id: "wisdom" },
    }).ok, true);
    const session = getWorkspaceSessionForTests();
    assert.equal(session.currentStep, "command-input");
    assert.equal(session.error, "");
    assert.equal(session.rollPresetLocked, true);
    assert.equal(session.rawInputsByStep[session.currentStepKey].id, "wisdom");
  } finally {
    unsubscribe();
  }
});

test("A9 existing command-input preserves duplicate-preset error and same preset resumes", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  try {
    assert.equal(openSaraBattleCommand("character-roll", null, {
      rollPreset: { kind: "ability-check", id: "strength" },
    }).ok, true);
    assert.equal(openSaraBattleCommand("character-roll", null, {
      rollPreset: { kind: "ability-check", id: "strength" },
    }).ok, true);
    const result = openSaraBattleCommand("character-roll", null, {
      rollPreset: { kind: "saving-throw", id: "wisdom" },
    });
    assert.equal(result.ok, false);
    assert.match(result.reason, /другой черновик проверки/);
  } finally {
    unsubscribe();
  }
});

test("A7 placeholder opening an existing roll-pick updates pickTab", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  try {
    assert.equal(openSaraBattleCommand("character-roll").ok, true);
    assert.equal(openSaraBattleCommand("character-roll", null, {
      rollPreset: { placeholder: true, kind: "saving-throw", id: "strength" },
    }).ok, true);
    const session = getWorkspaceSessionForTests();
    assert.equal(session.currentStep, "roll-pick");
    assert.equal(session.pickTab, "save");
  } finally {
    unsubscribe();
  }
});

test("A9 roll-pick and picked command-input survive suspend and restore", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  try {
    assert.equal(openSaraBattleCommand("character-roll").ok, true);
    assert.equal(suspendCurrentSession(), true);
    assert.equal(restoreParentSession(), true);
    assert.equal(getWorkspaceSessionForTests().currentStep, "roll-pick");

    fireWorkspaceInput(dialog, "rollTab", "skill", "radio");
    fireWorkspaceInput(dialog, "id", "acrobatics", "radio");
    assert.equal(getWorkspaceSessionForTests().currentStep, "command-input");
    assert.equal(suspendCurrentSession(), true);
    assert.equal(restoreParentSession(), true);
    assert.equal(getWorkspaceSessionForTests().currentStep, "command-input");
  } finally {
    unsubscribe();
  }
});

test("A10 roll-pick workspace inspection is labeled, not a draft, and reports roll-pick stage", () => {
  const { unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  try {
    assert.equal(openSaraBattleCommand("character-roll").ok, true);
    const inspected = getWorkspaceSessions().find((entry) =>
      entry.scenarioId === "character-roll");
    assert.ok(inspected);
    assert.equal(inspected.stage, "roll-pick");
    assert.equal(inspected.draft, false);
    assert.equal(inspected.label, "Выбрать бросок");
  } finally {
    unsubscribe();
  }
});
