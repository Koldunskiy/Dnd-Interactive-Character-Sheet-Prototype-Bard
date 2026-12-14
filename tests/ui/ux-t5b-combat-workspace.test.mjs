import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sara } from "../../data/sara.js";
import { createIncomingEventDraft } from "../../scripts/battle/incoming-event-draft.js";
import { renderIncomingWorkspace } from "../../scripts/render/render-incoming-workspace.js";
import { renderCommandWorkspace } from "../../scripts/render/render-command-workspace.js";
import { getSaraBattleCommandRegistry } from "../../scripts/battle/command-registry.js";
import {
  installWorkspaceFixture,
  fireWorkspaceAction,
  fireWorkspaceInput,
} from "../helpers/workspace-fixture.mjs";
import {
  openIncomingAttack,
  getWorkspaceSessionForTests,
} from "../../scripts/workspace/controller.js";
import {
  executeBattleCommand,
} from "../../scripts/battle/battle-commands.js";
import {
  getState,
  getSessionContext,
  updateSessionState,
  openCharacterSession,
} from "../../scripts/state.js";

function owner() {
  return { characterId: "sara-velaris", sessionGeneration: 1 };
}

function incomingView(state, draft) {
  const view = renderIncomingWorkspace({
    owner: owner(),
    workspaceType: "incoming",
    workspaceSessionId: "t5b-test",
    incomingDraft: draft,
  }, state);
  return `${view.body}${view.footer}`;
}

test("T5B save input presents compact save summary and optional DC", () => {
  const state = structuredClone(sara);
  const draft = createIncomingEventDraft(state, owner(), {
    saveContext: { ability: "dexterity", source: "unknown", rollMode: "normal" },
  });
  const markup = incomingView(state, draft);
  assert.match(markup, /Спасбросок:\s*Ловкость\s*\(\+10\)/);
  assert.match(markup, /<summary>Изменить<\/summary>/);
  assert.match(markup, /<details class="incoming-save-change" open>[\s\S]*data-choice-group="saveSource"[^>]*--choice-columns:3/);
  assert.match(markup, /<details class="incoming-save-change" open>[\s\S]*data-choice-group="saveAbility"[^>]*--choice-columns:3/);
  assert.match(markup, /data-choice-group="saveSource"[\s\S]*name="saveSource"\s+value="unknown"/);
  assert.doesNotMatch(markup, /<select[^>]*name="saveSource"|<select[^>]*name="saveAbility"/);
  assert.match(markup, /data-choice-group="rollMode"[^>]*--choice-columns:3/);
  assert.match(markup, /value="normal"[^>]*checked[^>]*>[\s\S]*Обычный/);
  assert.match(markup, /value="advantage"[^>]*>[\s\S]*Преимущество/);
  assert.match(markup, /value="disadvantage"[^>]*>[\s\S]*Помеха/);
  assert.match(markup, /<details class="incoming-save-dc"[^\n]*>[\s\S]*Сложность \(необязательно\)/);
  assert.match(markup, /Успех/);
  assert.match(markup, /Провал/);
  assert.match(markup, /Пока неизвестно/);
});

test("T5B spell save uses resistance-magic advantage copy", () => {
  const state = structuredClone(sara);
  const draft = createIncomingEventDraft(state, owner(), {
    saveContext: { ability: "dexterity", source: "spell", rollMode: "advantage" },
  });
  const markup = incomingView(state, draft);
  assert.doesNotMatch(markup, /<select[^>]*name="rollMode"/);
  assert.match(markup, /name="rollMode" value="advantage"/);
  assert.match(markup, /Сопротивление магии/);
});

test("T5B save consequence orders Spirit and damage basis details", () => {
  const state = structuredClone(sara);
  const draft = createIncomingEventDraft(state, owner(), {
    saveContext: { ability: "wisdom", source: "other", rollMode: "normal", dc: 12 },
  });
  draft.stage = "save-consequence";
  draft.saveDraft.firstD20 = "10";
  draft.saveDraft.rollMode = "normal";
  draft.saveDraft.baseOutcome = "failure";
  draft.saveDraft.baseOutcomeMode = "auto";
  draft.saveDraft.finalOutcome = "failure";
  draft.saveDraft.finalOutcomeMode = "auto";
  draft.saveDraft.hasDamage = true;
  draft.saveDraft.damageBasis = "full-effect";
  const markup = incomingView(state, draft);
  assert.ok(markup.indexOf("Дух спокойствия") < markup.indexOf("Выберите последствие спасброска"));
  assert.match(markup, /<details class="incoming-damage-basis"[^\n]*>[\s\S]*Как считать урон/);
  assert.match(markup, /name="damageBasis"/);
  assert.match(markup, /name="effectProfile"/);
});

test("T5B result renders concentration check and clear action", () => {
  const state = structuredClone(sara);
  state.combat.concentration = "Внушение";
  const draft = createIncomingEventDraft(state, owner(), { source: "melee" });
  draft.stage = "result";
  draft.appliedReceipt = {
    kind: "incoming-event",
    outcome: { hpBefore: 100, hpAfter: 76, tempHpBefore: 0, tempHpAfter: 0, effects: {} },
  };
  const markup = incomingView(state, draft);
  assert.match(markup, /Концентрация:\s*<strong>Внушение<\/strong>/);
  assert.match(markup, /СЛ 12/);
});

test("T5B result offers return and counteractions before close", () => {
  const state = structuredClone(sara);
  const draft = createIncomingEventDraft(state, owner(), { source: "projectile" });
  draft.stage = "result";
  draft.appliedReceipt = {
    kind: "incoming-event",
    outcome: { hpBefore: 100, hpAfter: 94, tempHpBefore: 0, tempHpAfter: 0,
      effects: { techniqueResult: { canCounterattack: true, canCatch: true } } },
  };
  const markup = incomingView(state, draft);
  assert.match(markup, /Контратаковать/);
  assert.match(markup, /Вернуть снаряд · 1 ци/);
  assert.ok(markup.indexOf("incoming-open-counter") < markup.indexOf('data-workspace-action="incoming-close"'));
});

test("T5B outcome hit is labeled as Попал", () => {
  const state = structuredClone(sara);
  const draft = createIncomingEventDraft(state, owner(), { source: "melee" });
  draft.stage = "outcome";
  const markup = incomingView(state, draft);
  assert.match(markup, /incoming-hit"[^>]*>Попал</);
  assert.match(markup, /incoming-miss"/);
});

test("P6/P7 incoming workspace has header navigation and stage-local footer matrix", () => {
  const state = structuredClone(sara);
  const draft = createIncomingEventDraft(state, owner(), { source: "melee" });
  draft.stage = "outcome";
  const view = renderIncomingWorkspace({
    owner: owner(),
    workspaceType: "incoming",
    workspaceSessionId: "p6-p7-test",
    incomingDraft: draft,
  }, state);
  assert.match(view.header, /incoming-cancel"/);
  assert.match(view.header, /Входящее событие/);
  assert.match(view.footer, /incoming-workspace__actions/);
  assert.match(view.footer, /incoming-hit"[^>]*>Попал/);
  assert.match(view.footer, /incoming-miss"/);
  assert.doesNotMatch(view.footer, /incoming-cancel"/);
  assert.doesNotMatch(view.body, /Урон по КД\./);
});

test("P6/P7 incoming workspace CSS uses a compact two-column footer matrix", () => {
  const css = readFileSync(new URL("../../styles/sara-ux-workspace.css", import.meta.url), "utf8");
  assert.match(css, /\.incoming-workspace__actions\{[^}]*display:grid[^}]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css, /incoming-workspace__heading\{[^}]*justify-content:flex-start/);
});

test("P3 mobile combat workspaces render die pickers for hit dice and deflection", () => {
  const state = structuredClone(sara);
  const hitDieSession = {
    scenarioId: "rest-hit-die:test",
    workspaceType: "command",
    currentStep: "command-input",
    currentStepKey: "command-input:rest-hit-die:test",
    command: { restStage: "hit-die" },
    rawInputsByStep: { "command-input:rest-hit-die:test": { roll: "6" } },
  };
  const hitDieView = renderCommandWorkspace(hitDieSession, state);
  assert.match(hitDieView.body, /data-die-picker="roll"/);
  assert.doesNotMatch(hitDieView.body, /name="roll"[^>]*type="text"/);

  for (const scenarioId of ["deflect-strike", "deflect-missile"]) {
    const session = {
      scenarioId,
      workspaceType: "command",
      currentStep: "command-input",
      currentStepKey: `command-input:${scenarioId}`,
      rawInputsByStep: { [`command-input:${scenarioId}`]: { deflectRoll: "4" } },
    };
    const view = renderCommandWorkspace(session, state);
    assert.match(view.body, /data-die-picker="deflectRoll"/);
  }

  const missileSession = {
    scenarioId: "deflect-missile",
    workspaceType: "command",
    currentStep: "missile-return",
    currentStepKey: "missile-return:test",
    rawInputsByStep: { "missile-return:test": { attackRoll: "14" } },
  };
  const missileView = renderCommandWorkspace(missileSession, state);
  assert.match(missileView.body, /data-die-picker="attackRoll"/);
  assert.doesNotMatch(missileView.body, /<input[^>]*name="attackRoll"[^>]*data-number="true"/);
});

test("T5B ability-check preset keeps change fields collapsed", () => {
  const state = structuredClone(sara);
  const session = {
    scenarioId: "character-roll",
    workspaceType: "command",
    currentStep: "command-input",
    currentStepKey: "command-input:character-roll",
    rawInputsByStep: { "command-input:character-roll": {
      kind: "ability-check", id: "persuasion", d20InputMode: "selected",
    } },
    rollPresetLocked: true,
  };
  const view = renderCommandWorkspace(session, state);
  assert.match(view.body, /Проверка:/);
  assert.match(view.body, /<details class="workspace-roll-change"[^>]*><summary>Изменить<\/summary>/);
  assert.match(view.body, /data-die-picker="firstD20"/);
  assert.doesNotMatch(view.body, /<input[^>]*name="firstD20"[^>]*data-number="true"/);
});

test("P3 character-roll renders one d20 picker and no advantage controls", () => {
  const state = structuredClone(sara);
  const session = {
    scenarioId: "character-roll",
    workspaceType: "command",
    currentStep: "command-input",
    currentStepKey: "command-input:character-roll",
    rawInputsByStep: { "command-input:character-roll": {
      kind: "ability-check", id: "athletics", rollMode: "advantage",
      firstD20: "12", secondD20: "18",
    } },
  };
  const view = renderCommandWorkspace(session, state);
  assert.match(view.body, /data-die-picker="firstD20"/);
  assert.doesNotMatch(view.body, /secondD20|data-workspace-action="roll-mode-/);
  assert.match(view.body, /name="rollMode" value="normal"/);
  assert.doesNotMatch(view.body, /<input[^>]*name="firstD20"[^>]*data-number="true"/);
});

test("T5B racial spell summaries include DC and poison damage rule", () => {
  const state = structuredClone(sara);
  const registry = getSaraBattleCommandRegistry(state);
  const poison = registry.find((entry) => entry.id === "racial-spell:poison-spray-2014");
  const animal = registry.find((entry) => entry.id === "racial-spell:animal-friendship-2014");
  const suggestion = registry.find((entry) => entry.id === "racial-spell:suggestion-2014");
  assert.match(poison.displaySummaryRu, /СЛ 17/);
  assert.match(poison.displaySummaryRu, /3к12 на 13 уровне/);
  assert.match(animal.displaySummaryRu, /СЛ 17/);
  assert.match(suggestion.displaySummaryRu, /СЛ 17/);
});

test("T5B concentration result covers damage DC, zero HP and missing HP", () => {
  const state = structuredClone(sara);
  state.combat.concentration = "Внушение";
  const six = createIncomingEventDraft(state, owner(), { source: "melee" });
  six.stage = "result";
  six.appliedReceipt = { kind: "incoming-event", outcome: {
    hpBefore: 100, hpAfter: 94, tempHpBefore: 0, tempHpAfter: 0, effects: {},
  } };
  assert.match(incomingView(state, six), /СЛ 10/);

  const twentyFour = createIncomingEventDraft(state, owner(), { source: "melee" });
  twentyFour.stage = "result";
  twentyFour.appliedReceipt = { kind: "incoming-event", outcome: {
    hpBefore: 100, hpAfter: 76, tempHpBefore: 0, tempHpAfter: 0, effects: {},
  } };
  assert.match(incomingView(state, twentyFour), /СЛ 12/);

  const zero = createIncomingEventDraft(state, owner(), { source: "melee" });
  zero.stage = "result";
  zero.appliedReceipt = { kind: "incoming-event", outcome: {
    hpBefore: 100, hpAfter: 0, tempHpBefore: 0, tempHpAfter: 0, effects: {},
  } };
  const zeroMarkup = incomingView(state, zero);
  assert.match(zeroMarkup, /ХП 0: концентрация теряется/);
  assert.match(zeroMarkup, /incoming-concentration-clear"[^>]*>Снять концентрацию/);

  const unknown = createIncomingEventDraft(state, owner(), { source: "melee" });
  unknown.stage = "result";
  unknown.appliedReceipt = { kind: "incoming-event", outcome: { effects: {} } };
  assert.match(incomingView(state, unknown), /СЛ 10 или половина урона, что больше/);

  const before = structuredClone(state);
  incomingView(state, twentyFour);
  assert.deepEqual(state, before);
  delete state.combat.concentration;
  const noConcentration = createIncomingEventDraft(state, owner(), { source: "melee" });
  noConcentration.stage = "result";
  noConcentration.appliedReceipt = { kind: "incoming-event", outcome: {
    hpBefore: 100, hpAfter: 76, tempHpBefore: 0, tempHpAfter: 0, effects: {},
  } };
  assert.doesNotMatch(incomingView(state, noConcentration), /incoming-concentration/);
});

test("H2 controller presents practice resources as Приёмы", () => {
  const source = readFileSync(new URL("../../scripts/workspace/attack-submit.js", import.meta.url), "utf8");
  assert.doesNotMatch(source, /Practiced требует|заряд Отработано/);
  assert.match(source, /Приёмы требуют подходящую технику/);
  assert.match(source, /заряд приёма потрачен/);
});

test("H3 concentration held and clear actions preserve state in result stage", () => {
  const fixture = installWorkspaceFixture({ embeddedHost: true });
  openCharacterSession("sara-velaris", () => ({ status: "missing" }));
  executeBattleCommand("start-battle", { rawD20: "10" });
  updateSessionState(getSessionContext(), (draft) => {
    draft.combat.concentration = "suggestion-2014";
    return draft;
  });
  assert.equal(openIncomingAttack(null, { mode: "direct-damage" }).ok, true);
  fireWorkspaceInput(fixture.dialog, "incomingDamage", "5");
  fireWorkspaceAction(fixture.dialog, "incoming-apply-damage");
  const heldDraftBefore = getWorkspaceSessionForTests().incomingDraft;
  assert.equal(heldDraftBefore.stage, "result");
  fireWorkspaceAction(fixture.dialog, "incoming-concentration-held");
  assert.equal(getState().combat.concentration, "suggestion-2014");
  assert.equal(getWorkspaceSessionForTests().incomingDraft.concentrationDismissed, true);
  assert.doesNotMatch(fixture.dialog.body.innerHTML, /incoming-concentration/);

  updateSessionState(getSessionContext(), (draft) => {
    draft.combat.concentration = "suggestion-2014";
    return draft;
  });
  const draft = getWorkspaceSessionForTests().incomingDraft;
  draft.concentrationDismissed = false;
  fireWorkspaceAction(fixture.dialog, "incoming-concentration-clear");
  assert.equal(getState().combat.concentration, "");
});

test("H4 racial summaries use derived racial save DC", () => {
  const source = readFileSync(new URL("../../scripts/battle/command-registry.js", import.meta.url), "utf8");
  assert.doesNotMatch(source, /const racialSaveDc\s*=/);
  assert.match(source, /derived\.racialSaveDc/);
});
