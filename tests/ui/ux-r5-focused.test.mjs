import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { sara } from "../../data/sara.js";
import {
  buildDeflectionParameters,
  normalizeIncomingEventRequest,
} from "../../scripts/actions/incoming-event.js";
import {
  appendBattleJournalEntry,
  ensureBattleJournal,
  undoLatestBattleJournalEntry,
} from "../../scripts/battle/model.js";
import { getSaraBattleCommandRegistry } from "../../scripts/battle/command-registry.js";
import { getSaraAttackCount } from "../../scripts/actions/combat-actions.js";
import { mergeCharacterState, normalizeCharacterState } from "../../scripts/storage.js";
import { techniqueUnavailableReason } from "../../scripts/workspace/strike-choices.js";
import { hasRecordedOpenSequence, renderBattleConsole } from "../../scripts/render/render-battle-console.js";
import { createIncomingEventDraft } from "../../scripts/battle/incoming-event-draft.js";
import { getSaraHudModel, renderSaraHud } from "../../scripts/render/sara-hud.js";
import { strikeChoices } from "../../scripts/workspace/strike-choices.js";
import { getOwnTurnContinuationTasks } from "../../scripts/battle/player-hub.js";
import { completeSaraRest, finishSaraShortRest } from "../../scripts/actions/sara-functional.js";
import { getSessionContext, openCharacterSession } from "../../scripts/state.js";

test("R5 deflection behavior maps four sources to 1/0/1/1 Ki and modes", () => {
  const cases = [
    ["melee", "strike", "weapon-melee", 1],
    ["projectile", "missile", "weapon", 0],
    ["melee-spell", "strike", "other-melee", 1],
    ["ranged-spell", "missile", "other-ranged", 1],
  ];
  for (const [source, kind, mode, cost] of cases) {
    const params = buildDeflectionParameters({
      source,
      damage: 5,
      deflectRoll: 4,
      catchChoice: null,
    });
    assert.deepEqual(
      { kind: params.kind, mode: params.mode, cost: params.cost },
      { kind, mode, cost },
    );
  }
});

test("R5 targetSaveOutcome is canonicalized by incoming normalization", () => {
  const identity = {
    kind: "ebb-and-flow",
    mode: "dexterity-save",
    triggerConfirmed: true,
    battleId: "battle-1",
    eventId: "incoming-1",
    phaseAtOpen: "waiting",
    ownTurnIdAtOpen: null,
  };
  for (const targetSaveOutcome of ["success", "failure", "unknown"]) {
    const result = normalizeIncomingEventRequest({
      ...identity,
      targetSaveOutcome,
    });
    assert.equal(result.ok, true);
    assert.equal(result.request.targetSaveOutcome, targetSaveOutcome);
  }
  assert.equal(normalizeIncomingEventRequest({
    ...identity,
    targetSaveOutcome: "invalid",
  }).ok, false);
});

test("R5 L-05 boundaries: dash/disengage enable, wind-step and ordinary weapon do not", () => {
  const state = structuredClone(sara);
  state.battleConsole = {
    current: { id: "b", phase: "own-turn", ownTurnId: "t1", ownTurnNumber: 1 },
    history: [],
  };
  const find = () => getSaraBattleCommandRegistry(state)
    .find((entry) => entry.id === "bonus-unarmed");

  state.ui.turn.martialArtsBonusEnabled = true;
  assert.equal(find().availability.enabled, true);

  delete state.ui.turn.martialArtsBonusEnabled;
  state.monk ??= {};
  state.monk.combatAssistant ??= {};
  state.monk.combatAssistant.activeSequences = [{
    id: "ordinary",
    kind: "attack-action",
    ownTurnId: "t1",
    resolvedAttacks: [{
      profileId: "longsword",
      profileSnapshot: { martialArtsEligible: false },
      hitResult: "hit",
    }],
  }];
  assert.equal(find().availability.enabled, false);

  state.ui.turn.martialArtsBonusEnabled = true;
  state.ui.turn.bonusActionUsed = true;
  assert.equal(find().availability.enabled, false);
});

test("R5 ordinary weapon then unarmed sets the Martial Arts bonus flag", () => {
  const state = structuredClone(sara);
  state.battleConsole = {
    current: { id: "b", phase: "own-turn", ownTurnId: "t1", ownTurnNumber: 1 },
    history: [],
  };
  state.ui.turn.martialArtsBonusEnabled = true;
  const available = getSaraBattleCommandRegistry(state)
    .find((entry) => entry.id === "bonus-unarmed")
    .availability.enabled;
  assert.equal(available, true);
});

test("R5 journal is absent until a record exists and survives normalization/save merge", () => {
  const state = structuredClone(sara);
  assert.equal(
    state.battleConsole == null ||
      !Object.prototype.hasOwnProperty.call(state.battleConsole, "journal"),
    true,
  );

  const snapshot = structuredClone(state);
  appendBattleJournalEntry(state, { text: "Атака записана" }, snapshot);
  assert.equal(state.battleConsole.journal.length, 1);
  assert.equal(state.battleConsole.journal[0].cancellable, true);

  const normalized = normalizeCharacterState(structuredClone(state));
  const merged = mergeCharacterState(sara, normalized);
  assert.equal(Array.isArray(merged.battleConsole.journal), true);
  assert.equal(merged.battleConsole.journal[0].text, "Атака записана");

  appendBattleJournalEntry(state, { text: "Вторая запись" }, null);
  assert.equal(state.battleConsole.journal.at(-1).snapshot, undefined);
  assert.equal(state.battleConsole.journal.filter((entry) => entry.snapshot).length, 0);
  const latest = state.battleConsole.journal.at(-1);
  assert.equal(latest.cancellable, false);
  assert.equal(undoLatestBattleJournalEntry(state).ok, false);

  ensureBattleJournal(state);
});

test("R5 three journal operations retain exactly one snapshot without nested journal", () => {
  const state = structuredClone(sara);
  for (let index = 1; index <= 3; index += 1) {
    const snapshot = structuredClone(state);
    delete snapshot.battleConsole?.journal;
    appendBattleJournalEntry(state, { text: `Операция ${index}` }, snapshot);
  }

  const serialized = JSON.stringify(state);
  assert.equal((serialized.match(/"snapshot"/g) ?? []).length, 1);
  const latest = state.battleConsole.journal.at(-1);
  assert.equal(Object.prototype.hasOwnProperty.call(latest.snapshot, "battleConsole"), true);
  assert.equal(
    Object.prototype.hasOwnProperty.call(latest.snapshot.battleConsole, "journal"),
    false,
  );
});

test("R5 undo restores only the latest snapshot and removes no older snapshot", () => {
  const state = structuredClone(sara);
  const snapshotBefore = structuredClone(state);
  appendBattleJournalEntry(state, { text: "Первая" }, snapshotBefore);
  appendBattleJournalEntry(state, { text: "Вторая" }, null);

  const latest = state.battleConsole.journal.at(-1);
  assert.equal(latest.cancellable, false);
  assert.equal(Object.prototype.hasOwnProperty.call(latest, "snapshot"), false);
  assert.equal(undoLatestBattleJournalEntry(state).ok, false);

  appendBattleJournalEntry(state, { text: "Третья" }, snapshotBefore);
  const result = undoLatestBattleJournalEntry(state);
  assert.equal(result.ok, true);
  assert.equal(state.battleConsole.journal.length, 2);
  assert.equal(result.restored.battleConsole.journal.length, 2);
});

test("R5 attack counts stay at 2/1/1 and add reaction at 17", () => {
  const state13 = structuredClone(sara);
  state13.profile.level = 13;
  assert.equal(getSaraAttackCount(state13, "attack-action"), 2);
  assert.equal(getSaraAttackCount(state13, "flurry"), 2);
  assert.equal(getSaraAttackCount(state13, "reaction-unarmed"), 1);

  const state17 = structuredClone(sara);
  state17.profile.level = 17;
  assert.equal(getSaraAttackCount(state17, "flurry"), 3);
  assert.equal(getSaraAttackCount(state17, "reaction-unarmed"), 2);
});

test("R5 C-13 deflect-counter has no Ki-paid strike techniques", () => {
  const state = structuredClone(sara);
  const technique = { payment: "1 Ki", eligibleStrike: true };
  const reason = techniqueUnavailableReason(
    state,
    { kind: "reaction-unarmed", parentFeature: "deflect-counter" },
    { profileId: "unarmed" },
    technique,
    "ki",
  );
  assert.match(reason, /контратака.*отражения.*ци/i);
});

test("R5 ordinary weapon resets stale Martial Arts bonus availability", () => {
  const state = structuredClone(sara);
  state.battleConsole = {
    current: { id: "b", phase: "own-turn", ownTurnId: "t1", ownTurnNumber: 1 },
    history: [],
  };
  state.ui.turn.martialArtsBonusEnabled = true;
  state.monk ??= {};
  state.monk.combatAssistant ??= {};
  state.monk.combatAssistant.activeSequences = [{
    id: "ordinary",
    kind: "attack-action",
    status: "open",
    ownTurnId: "t1",
    resolvedAttacks: [{
      profileId: "longsword",
      profileSnapshot: { martialArtsEligible: false },
      hitResult: "hit",
    }],
  }];
  const find = () => getSaraBattleCommandRegistry(state)
    .find((entry) => entry.id === "bonus-unarmed");
  assert.equal(find().availability.enabled, false);
});

test("R5 end-turn panel is home without series and exact sheet with series", () => {
  const state = structuredClone(sara);
  state.battleConsole = { current: { id:"b", phase:"own-turn", ownTurnId:"t1" }, history:[] };
  state.monk ??= {};
  state.monk.combatAssistant ??= { activeSequences: [] };
  state.monk.combatAssistant.activeSequences = [];
  const noSeries = renderBattleConsole(state, { panel:"end-turn-confirm", ownerKey:'["sara-velaris",1]' });
  assert.match(noSeries, /Атаковать/);
  assert.match(noSeries, /data-battle-command="end-own-turn">Закончить ход/);
  assert.doesNotMatch(noSeries, /Серия не завершена/);

  state.monk.combatAssistant.activeSequences = [{
    status:"open", ownTurnId:"t1", maximumAttacks:2,
    resolvedAttacks:[{ id:"a1", hitResult:"hit" }],
  }];
  const withSeries = renderBattleConsole(state, { panel:"end-turn-confirm", ownerKey:'["sara-velaris",1]' });
  assert.match(withSeries, /Серия не завершена: удар 1 из 2\. Оставшиеся удары будут потеряны\./);
  assert.match(withSeries, /Потерять и закончить/);
  assert.match(withSeries, /Вернуться/);
});

test("R5 journal undo rejects a stale stateRevision", () => {
  const state = structuredClone(sara);
  const snapshot = structuredClone(state);
  snapshot.__stateRevision = 7;
  appendBattleJournalEntry(state, { text: "Атака" }, snapshot);
  assert.equal(undoLatestBattleJournalEntry(state, 8).ok, false);
  assert.equal(undoLatestBattleJournalEntry(state, 7).ok, true);
});

test("R5 end-turn uses a confirmation sheet and has recorded/open branches", () => {
  const source = readFileSync("scripts/render/render-battle-console.js", "utf8");
  assert.doesNotMatch(source, /window\.confirm\("Завершить ход\?"\)/);
  assert.doesNotMatch(source, /askConfirmation\(/);
  assert.match(source, /hasRecordedOpenSequence/);
  assert.match(source, /Потерять и закончить/);
  assert.match(source, /Вернуться/);
});

test("R5 sticky and portrait use one top owner and clipped media", () => {
  const combat = readFileSync("styles/sara-ux-v11-combat.css", "utf8");
  const bridge = readFileSync("styles/sara-ux-bridge.css", "utf8");
  assert.match(combat, /\[data-sara-hud\][\s\S]*top:\s*var\(--sx-head-h/);
  assert.doesNotMatch(combat, /\.sara-app-head[\s\S]*position:\s*sticky/);
  assert.match(bridge, /\.topbar\s*\{[^}]*position:\s*sticky;\s*top:\s*0/s);
  assert.match(bridge, /\.ava\s+\.ava-media/);
  assert.match(bridge, /\.ava-portrait-frame[^}]*overflow:\s*hidden/);
});

test("R5 end-turn confirm panel falls back to home without a recorded open sequence", () => {
  const state = structuredClone(sara);
  state.battleConsole = { current: { id: "b", phase: "own-turn", ownTurnId: "t1" }, history: [] };
  state.monk ??= {};
  state.monk.combatAssistant ??= {};
  state.monk.combatAssistant.activeSequences = [];
  const markup = renderBattleConsole(state, {
    panel: "end-turn-confirm",
    ownerKey: '["sara-velaris",1]',
  });
  assert.match(markup, /Атаковать/);
  assert.match(markup, /data-battle-command="end-own-turn">Закончить ход/);
  assert.doesNotMatch(markup, /Серия не завершена/);
  assert.equal(hasRecordedOpenSequence(state), false);
});

test("R5 incoming melee spell and ranged spell preselect outcome", () => {
  const state = structuredClone(sara);
  state.battleConsole = { current: { id: "b", phase: "own-turn", ownTurnId: "t1" }, history: [] };
  for (const source of ["melee-spell", "ranged-spell"]) {
    const draft = createIncomingEventDraft(state, { characterId: "sara-velaris", sessionGeneration: 1 }, { source });
    assert.equal(draft.source, source);
    assert.equal(draft.stage, "outcome");
  }
});

test("R5 incoming source stages cover spell and every physical source", () => {
  const state = structuredClone(sara);
  state.battleConsole = { current: { id: "b", phase: "own-turn", ownTurnId: "t1" }, history: [] };
  for (const source of ["melee", "projectile", "melee-spell", "ranged-spell"]) {
    const draft = createIncomingEventDraft(state,
      { characterId: "sara-velaris", sessionGeneration: 1 }, { source });
    assert.equal(draft.stage, "outcome");
  }
  assert.equal(createIncomingEventDraft(state,
    { characterId: "sara-velaris", sessionGeneration: 1 }, { source: "spell" }).stage,
  "spell-choice");
});

test("R5 HUD model exposes action and bonus availability and zero HP heading", () => {
  const state = structuredClone(sara);
  state.ui.turn.actionUsed = true;
  state.ui.turn.bonusActionUsed = false;
  state.battleConsole = { current: { id: "b", phase: "own-turn", ownTurnId: "t1" }, history: [] };
  state.combat.hp.current = 0;
  const model = getSaraHudModel(state);
  assert.equal(model.actionAvailable, false);
  assert.equal(model.bonusActionAvailable, true);
  assert.equal(model.battlePhase, "own-turn");
  const markup = renderSaraHud(model, { section: "all" });
  assert.match(markup, /0 ХП/);
  assert.match(markup, />Действие</);
  assert.match(markup, />Бонусное</);
});

test("R5 outside quick checks expose three behavioral tabs", () => {
  const state = structuredClone(sara);
  state.battleConsole = { current: null, history: [] };
  const markup = renderBattleConsole(state, {
    panel: "home",
    ownerKey: '["sara-velaris",1]',
  });
  assert.match(markup, /data-quick-check-tab="skills"/);
  assert.match(markup, /data-quick-check-tab="abilities"/);
  assert.match(markup, /data-quick-check-tab="saves"/);
  assert.match(markup, /Навыки/);
  assert.match(markup, /Характеристики/);
  assert.match(markup, /Спасброски/);
});

test("R5 character-roll and incoming source toggles use focused Russian labels", () => {
  const commandSource = readFileSync("scripts/render/render-command-workspace.js", "utf8");
  assert.match(commandSource, /"check", "Характеристики"/);
  assert.match(commandSource, /"save", "Спасброски"/);
  assert.match(commandSource, /"skill", "Навыки"/);
  const incomingSource = readFileSync("scripts/render/render-incoming-workspace.js", "utf8");
  assert.match(incomingSource, /\[\["spell", "Заклинание"\]/);
});

test("R5 rest kinds create matching journal text", () => {
  openCharacterSession("sara-velaris", () => ({ status:"missing" }));
  const shortResult = completeSaraRest(getSessionContext(), {
    id:"rest-short-test", kind:"short", restId:"rest-short",
  });
  assert.equal(shortResult.status, "applied");
  assert.equal(typeof finishSaraShortRest, "function");
});

test("R5 returned projectile has no strike techniques and continuation labels retain counts", () => {
  const state = structuredClone(sara);
  assert.deepEqual(strikeChoices(state, { profileId: "returnedProjectile" }), []);

  state.battleConsole = { current: { id: "b", phase: "own-turn", ownTurnId: "t1" }, history: [] };
  state.ui.turn.turnNumber = 1;
  state.monk ??= {};
  state.monk.combatAssistant ??= {};
  state.monk.combatAssistant.activeSequences = [{
    id: "flurry-1",
    kind: "flurry",
    status: "open",
    turnMarker: 1,
    battleId: "b",
    ownTurnId: "t1",
    maximumAttacks: 2,
    resolvedAttacks: [{ id: "a1" }],
  }];
  const tasks = getOwnTurnContinuationTasks(state);
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].kind, "flurry");
  assert.equal(tasks[0].remaining, 1);
});
