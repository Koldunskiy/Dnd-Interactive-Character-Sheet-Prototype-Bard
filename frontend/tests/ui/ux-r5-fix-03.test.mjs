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
import { bindBattleConsole } from "../../scripts/render/render-battle-console.js";
import { FixtureNode } from "../helpers/workspace-fixture.mjs";
import { renderCommandWorkspace } from "../../scripts/render/render-command-workspace.js";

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
    assert.doesNotMatch(dialog.body.innerHTML, /data-choice-group="id"/);
    assert.match(dialog.body.innerHTML, /roll-pick-options/);
    assert.match(dialog.body.innerHTML, /data-workspace-action="roll-pick-select"/);
    assert.doesNotMatch(dialog.body.innerHTML, /name="firstD20"/);
  } finally {
    unsubscribe();
  }
});

test("RED-W2V first roll-pick has no picked highlight", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  try {
    assert.equal(openSaraBattleCommand("character-roll").ok, true);
    assert.doesNotMatch(dialog.body.innerHTML, /aria-current="true"/);
  } finally {
    unsubscribe();
  }
});

test("RED-W2V tab change clears picked highlight", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  try {
    assert.equal(openSaraBattleCommand("character-roll").ok, true);
    fireWorkspaceInput(dialog, "rollTab", "save", "radio");
    assert.doesNotMatch(dialog.body.innerHTML, /aria-current="true"/);
    fireWorkspaceInput(dialog, "rollTab", "skill", "radio");
    assert.doesNotMatch(dialog.body.innerHTML, /aria-current="true"/);
  } finally {
    unsubscribe();
  }
});

test("RED-W2V back restores highlight only for selected pickedId", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  try {
    assert.equal(openSaraBattleCommand("character-roll").ok, true);
    fireWorkspaceAction(dialog, "roll-pick-select", { rollId: "strength" });
    fireWorkspaceAction(dialog, "back");
    assert.equal(getWorkspaceSessionForTests().pickedId, "strength");
    assert.match(dialog.body.innerHTML, /data-roll-id="strength"[^>]*aria-current="true"|aria-current="true"[^>]*data-roll-id="strength"/);
    assert.equal((dialog.body.innerHTML.match(/aria-current="true"/g) ?? []).length, 1);
    fireWorkspaceAction(dialog, "roll-pick-select", { rollId: "strength" });
    assert.equal(getWorkspaceSessionForTests().currentStep, "command-input");
  } finally {
    unsubscribe();
  }
});

test("W2V different pick after Back changes highlight and tab change clears it", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  try {
    assert.equal(openSaraBattleCommand("character-roll").ok, true);
    fireWorkspaceAction(dialog, "roll-pick-select", { rollId: "strength" });
    fireWorkspaceAction(dialog, "back");
    fireWorkspaceAction(dialog, "roll-pick-select", { rollId: "dexterity" });
    fireWorkspaceAction(dialog, "back");
    assert.equal((dialog.body.innerHTML.match(/aria-current="true"/g) ?? []).length, 1);
    assert.match(dialog.body.innerHTML, /data-roll-id="dexterity"[^>]*aria-current="true"/);

    fireWorkspaceInput(dialog, "rollTab", "save", "radio");
    assert.doesNotMatch(dialog.body.innerHTML, /aria-current="true"/);
  } finally {
    unsubscribe();
  }
});

test("W2V Wisdom highlight does not appear on check tab", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  try {
    assert.equal(openSaraBattleCommand("character-roll").ok, true);
    fireWorkspaceInput(dialog, "rollTab", "save", "radio");
    fireWorkspaceAction(dialog, "roll-pick-select", { rollId: "wisdom" });
    fireWorkspaceAction(dialog, "back");
    assert.match(dialog.body.innerHTML, /data-roll-id="wisdom"[^>]*aria-current="true"/);
    fireWorkspaceInput(dialog, "rollTab", "check", "radio");
    assert.doesNotMatch(dialog.body.innerHTML, /aria-current="true"/);
  } finally {
    unsubscribe();
  }
});

test("RED-W2B roll-pick uses action button and first Strength click enters input", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  try {
    assert.equal(openSaraBattleCommand("character-roll").ok, true);
    assert.doesNotMatch(dialog.body.innerHTML, /data-choice-group="id"/);
    assert.match(dialog.body.innerHTML, /data-workspace-action="roll-pick-select"/);
    fireWorkspaceAction(dialog, "roll-pick-select", { rollId: "strength" });
    assert.equal(getWorkspaceSessionForTests().currentStep, "command-input");
  } finally {
    unsubscribe();
  }
});

test("source guard: battle [data-roll-preset] emitter marks placeholder preset", async () => {
  const source = await import("node:fs").then(({ readFileSync }) =>
    readFileSync("scripts/render/render-battle-console.js", "utf8"));
  assert.match(source, /rollPreset:\s*\{\s*kind,\s*id:\s*"strength",\s*placeholder:\s*true\s*\}/);
});

test("W2V real data-roll-preset click opens save/check roll-pick placeholders", () => {
  for (const kind of ["saving-throw", "ability-check"]) {
    const { unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
    const root = new FixtureNode();
    root.querySelector = () => null;
    root.contains = () => true;
    root.dataset = {};
    bindBattleConsole(root);
    const button = new FixtureNode();
    button.dataset.rollPreset = kind;
    button.disabled = false;
    button.closest = (selector) => selector === "[data-roll-preset]" ? button : null;
    const click = root.listeners.get("click")?.[0];
    assert.ok(click);
    click({ target: button });
    const session = getWorkspaceSessionForTests();
    assert.equal(session.currentStep, "roll-pick");
    assert.equal(session.pickTab, kind === "saving-throw" ? "save" : "check");
    assert.notEqual(session.currentStep, "command-input");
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

test("A4 rollPreset.placeholder opens roll-pick and maps kind to check or save", () => {
  const checkFixture = installWorkspaceFixture({ embeddedHost: true });
  try {
    assert.equal(openSaraBattleCommand("character-roll", null, {
      rollPreset: { kind: "ability-check", id: "strength", placeholder: true },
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
      rollPreset: { kind: "saving-throw", id: "wisdom", placeholder: true },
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
    fireWorkspaceAction(dialog, "roll-pick-select", { rollId: "strength" });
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
    fireWorkspaceAction(dialog, "roll-pick-select", { rollId: "athletics" });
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

test("A7 navigation states use Close or Back plus Close by character-roll step", () => {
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
    fireWorkspaceAction(pickedFixture.dialog, "roll-pick-select", { rollId: "strength" });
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

test("A9 duplicate preset existing command-input preserves error and same preset resumes", () => {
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

test("A7 existing roll-pick placeholder updates pickTab", () => {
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

test("A9-suspend roll-pick and picked command-input survive suspend and restore", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  try {
    assert.equal(openSaraBattleCommand("character-roll").ok, true);
    assert.equal(suspendCurrentSession(), true);
    assert.equal(restoreParentSession(), true);
    assert.equal(getWorkspaceSessionForTests().currentStep, "roll-pick");

    fireWorkspaceInput(dialog, "rollTab", "skill", "radio");
    fireWorkspaceAction(dialog, "roll-pick-select", { rollId: "acrobatics" });
    assert.equal(getWorkspaceSessionForTests().currentStep, "command-input");
    assert.equal(suspendCurrentSession(), true);
    assert.equal(restoreParentSession(), true);
    assert.equal(getWorkspaceSessionForTests().currentStep, "command-input");
  } finally {
    unsubscribe();
  }
});

test("W2B first Strength click enters command-input and repeat action on command-input is ignored", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  try {
    assert.equal(openSaraBattleCommand("character-roll").ok, true);
    fireWorkspaceAction(dialog, "roll-pick-select", { rollId: "strength" });
    assert.equal(getWorkspaceSessionForTests().currentStep, "command-input");
    fireWorkspaceAction(dialog, "roll-pick-select", { rollId: "strength" });
    assert.equal(getWorkspaceSessionForTests().currentStep, "command-input");
  } finally {
    unsubscribe();
  }
});

test("W2B invalid id and repeated action on command-input are ignored", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  try {
    assert.equal(openSaraBattleCommand("character-roll").ok, true);
    const beforeInvalid = structuredClone(getWorkspaceSessionForTests());
    fireWorkspaceAction(dialog, "roll-pick-select", { rollId: "not-a-roll" });
    assert.deepEqual(getWorkspaceSessionForTests(), beforeInvalid);

    fireWorkspaceAction(dialog, "roll-pick-select", { rollId: "strength" });
    const beforeRepeat = structuredClone(getWorkspaceSessionForTests());
    fireWorkspaceAction(dialog, "roll-pick-select", { rollId: "dexterity" });
    assert.deepEqual(getWorkspaceSessionForTests(), beforeRepeat);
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
