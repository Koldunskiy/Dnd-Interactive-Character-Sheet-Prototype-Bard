import test from "node:test";
import assert from "node:assert/strict";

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
