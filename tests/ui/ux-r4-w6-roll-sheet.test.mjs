import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderCommandWorkspace } from "../../scripts/render/render-command-workspace.js";
import { sara } from "../../data/sara.js";
import { FixtureForm, installWorkspaceFixture, fireWorkspaceInput, fireWorkspaceAction } from "../helpers/workspace-fixture.mjs";
import {
  getWorkspaceSessionForTests,
  openSaraBattleCommand,
} from "../../scripts/workspace/controller.js";
import { getState } from "../../scripts/state.js";
import { getSaraRollBreakdown } from "../../scripts/rolls/providers/sara-roll-breakdown.js";

function rollSession(kind = "ability-check", id = "strength") {
  return {
    scenarioId: "character-roll",
    workspaceType: "command",
    currentStep: "roll-pick",
    currentStepKey: "roll-pick:character-roll",
    pickTab: kind === "saving-throw" ? "save"
      : id && ["acrobatics", "animalHandling", "arcana", "athletics", "deception",
        "history", "insight", "intimidation", "investigation", "medicine", "nature",
        "perception", "performance", "persuasion", "religion", "sleightOfHand",
        "stealth", "survival"].includes(id) ? "skill" : "check",
    fromPick: false,
    rawInputsByStep: {
      "roll-pick:character-roll": {
        kind,
        id,
      },
    },
  };
}

test("W6 unified roll sheet exposes three tabs and no legacy select controls", () => {
  const view = renderCommandWorkspace(rollSession("ability-check", "athletics"), structuredClone(sara));
  assert.match(view.body, /data-choice-group="rollTab"/);
  assert.match(view.body, /value="check"/);
  assert.match(view.body, /value="save"/);
  assert.match(view.body, /value="skill"/);
  assert.match(view.body, /roll-pick-options/);
  assert.match(view.body, /data-workspace-action="roll-pick-select"/);
  assert.doesNotMatch(view.body, /<select[^>]*name="(?:kind|id)"/);
  assert.doesNotMatch(view.body, /<details class="roll-skill-picker"|class="workspace-roll-change"/);
});

test("W6 rerenders check, save and skill lists with matching modifiers", () => {
  const state = structuredClone(sara);
  const checkView = renderCommandWorkspace(
    rollSession("ability-check", "strength"),
    state,
  );
  assert.match(checkView.body, /value="check"[^>]*checked/);
  assert.match(checkView.body, /Проверка/);
  assert.match(checkView.body, /Сила\s+[+−]\d/);

  const saveView = renderCommandWorkspace(
    rollSession("saving-throw", "wisdom"),
    state,
  );
  assert.match(saveView.body, /value="save"[^>]*checked/);
  assert.match(saveView.body, /Спасбросок/);
  assert.match(saveView.body, /Мудрость\s+[+−]\d/);

  const skillView = renderCommandWorkspace(
    rollSession("ability-check", "acrobatics"),
    state,
  );
  assert.match(skillView.body, /value="skill"[^>]*checked/);
  assert.match(skillView.body, /Навык/);
  assert.match(skillView.body, /Акробатика\s+[+−]\d/);
});

test("W6 quick roll tab click rerenders skill, save and check id lists", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  try {
    assert.equal(openSaraBattleCommand("character-roll", null, {
      battleQuickEntry: true,
    }).ok, true);

    fireWorkspaceInput(dialog, "rollTab", "skill");
    assert.match(dialog.body.innerHTML, /Акробатика\s+[+−]\d/);
    assert.doesNotMatch(dialog.body.innerHTML, /Сила\s+[+−]\d/);

    fireWorkspaceInput(dialog, "rollTab", "save");
    assert.match(dialog.body.innerHTML, /Мудрость\s+[+−]\d/);
    assert.doesNotMatch(dialog.body.innerHTML, /Акробатика\s+[+−]\d/);
    assert.match(dialog.body.innerHTML, /value="save"[^>]*checked/);
    assert.match(dialog.body.innerHTML, /Спасбросок/);

    fireWorkspaceInput(dialog, "rollTab", "check");
    assert.match(dialog.body.innerHTML, /Сила\s+[+−]\d/);
    assert.doesNotMatch(dialog.body.innerHTML, /Акробатика\s+[+−]\d/);
    assert.match(dialog.body.innerHTML, /value="check"[^>]*checked/);
    assert.match(dialog.body.innerHTML, /Проверка/);
  } finally {
    unsubscribe();
  }
});

test("W6 saving preset stays in the command roll sheet instead of redirecting to incoming", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  try {
    assert.equal(openSaraBattleCommand("character-roll", null, {
      rollPreset: { kind: "saving-throw", id: "wisdom" },
    }).ok, true);
    const session = getWorkspaceSessionForTests();
    assert.equal(session.workspaceType, "command");
    assert.equal(session.scenarioId, "character-roll");
    assert.equal(session.incomingDraft, undefined);
    assert.doesNotMatch(dialog.body.innerHTML, /data-choice-group="rollTab"|data-choice-group="id"/);
    assert.match(dialog.body.innerHTML, /Мудрость/);
    assert.match(dialog.body.innerHTML, /Преимущество у вас на спасброски/);
  } finally {
    unsubscribe();
  }
});

test("W6 roll tabs switch kind and id without creating an incoming save draft", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  try {
    assert.equal(openSaraBattleCommand("character-roll").ok, true);
    const rollTab = dialog.body.querySelector('[data-workspace-field][name="rollTab"]');
    assert.ok(rollTab);

    fireWorkspaceInput(dialog, "rollTab", "save");
    let session = getWorkspaceSessionForTests();
    let draft = session.rawInputsByStep[session.currentStepKey];
    assert.equal(session.workspaceType, "command");
    assert.equal(draft.kind, "saving-throw");
    assert.equal(draft.id, "strength");

    fireWorkspaceInput(dialog, "rollTab", "skill");
    session = getWorkspaceSessionForTests();
    draft = session.rawInputsByStep[session.currentStepKey];
    assert.equal(draft.kind, "ability-check");
    assert.ok(draft.id);
  } finally {
    unsubscribe();
  }
});

test("W6 opening character-roll without preset gives a non-empty id matching the selected id tile", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  try {
    assert.equal(openSaraBattleCommand("character-roll").ok, true);
    const session = getWorkspaceSessionForTests();
    assert.equal(session.currentStep, "roll-pick");
    assert.equal(session.pickTab, "check");
    assert.equal(session.fromPick, false);
    const draft = session.rawInputsByStep[session.currentStepKey];
    assert.ok(draft.id);
    assert.doesNotMatch(dialog.body.innerHTML, /data-choice-group="id"/);
    assert.match(dialog.body.innerHTML, /data-workspace-action="roll-pick-select"/);
    assert.doesNotMatch(dialog.body.innerHTML, /name="firstD20"/);
    fireWorkspaceAction(dialog, "roll-pick-select", { rollId: draft.id });
    const selected = getWorkspaceSessionForTests();
    assert.equal(selected.currentStep, "command-input");
    assert.equal(selected.fromPick, true);
    assert.equal(selected.rawInputsByStep[selected.currentStepKey].id, draft.id);
    assert.doesNotMatch(dialog.body.innerHTML, /data-choice-group="rollTab"|data-choice-group="id"/);
  } finally {
    unsubscribe();
  }
});

test("W6 saving throw tab records one wisdom roll and stays in command session", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  try {
    assert.equal(openSaraBattleCommand("character-roll").ok, true);
    fireWorkspaceInput(dialog, "rollTab", "save", "radio");
    fireWorkspaceAction(dialog, "roll-pick-select", { rollId: "wisdom" });
    fireWorkspaceInput(dialog, "firstD20", "15");
    dialog.forms.command = new FixtureForm("command", {
      kind: "saving-throw",
      id: "wisdom",
      d20InputMode: "selected",
      rollMode: "preselected",
      firstD20: "15",
      secondD20: "",
    });

    const before = getState().characterRolls?.records?.length ?? 0;
    fireWorkspaceAction(dialog, "record-roll", { rollOutcome: "unknown" });

    const state = getState();
    const records = state.characterRolls?.records ?? [];
    assert.equal(records.length, before + 1);
    const record = records.at(-1);
    assert.equal(record.kind, "saving-throw");
    assert.equal(record.ability, "wisdom");
    const breakdown = getSaraRollBreakdown(state, "saving-throw", "wisdom");
    assert.equal(record.totalModifier, breakdown.totalModifier);
    assert.equal(getWorkspaceSessionForTests().workspaceType, "command");
  } finally {
    unsubscribe();
  }
});

test("W6 removes redirect and switch imports/functions from the workspace modules", () => {
  const lifecycle = readFileSync("scripts/workspace/lifecycle.js", "utf8");
  const dispatch = readFileSync("scripts/workspace/dispatch.js", "utf8");
  const sessionInput = readFileSync("scripts/workspace/session-input.js", "utf8");
  assert.doesNotMatch(lifecycle, /openSaraSavingThrow|switchGenericToSavingThrow/);
  assert.doesNotMatch(dispatch, /switchGenericToSavingThrow/);
  assert.doesNotMatch(sessionInput, /switchGenericToSavingThrow|createIncomingEventDraft|getSaraRollBreakdown/);
});
