import test from "node:test";
import assert from "node:assert/strict";

import { character as aurelia } from "../../data/character.js";
import { sara } from "../../data/sara.js";
import { edvin } from "../../data/edvin.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";

globalThis.window = {
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  confirm: () => true,
  alert() {},
};

const { createActionHandlers } = await import("../../scripts/action-handlers.js");
const { openCharacterSession, getState } = await import("../../scripts/state.js");
const actions = createActionHandlers({ resetState: () => {} });
const levelBy = (state, delta) => actions["level-adjust"](state, { dataset: { delta: String(delta) } });

test("bard level up raises the fixed max HP by the average die plus CON and adds the gain to current HP", () => {
  const state = structuredClone(aurelia);
  state.combat.hp.current = 40;
  levelBy(state, 1);
  assert.equal(state.profile.level, 13);
  assert.equal(state.combat.hp.maxOverride, 120);
  assert.equal(getDerivedStats(state).maxHitPoints, 120);
  assert.equal(state.combat.hp.current, 49);
});

test("bard level up at full HP keeps HP full", () => {
  const state = structuredClone(aurelia);
  assert.equal(state.combat.hp.current, 111);
  levelBy(state, 1);
  assert.equal(state.combat.hp.current, getDerivedStats(state).maxHitPoints);
});

test("bard level down lowers the max HP and caps current HP", () => {
  const state = structuredClone(aurelia);
  levelBy(state, -1);
  assert.equal(state.profile.level, 11);
  assert.equal(state.combat.hp.maxOverride, 102);
  assert.equal(getDerivedStats(state).maxHitPoints, 102);
  assert.equal(state.combat.hp.current, 102);
});

test("hit dice follow the level and never exceed it", () => {
  const up = structuredClone(aurelia);
  up.combat.hitDice = { total: 12, remaining: 5 };
  levelBy(up, 1);
  assert.deepEqual(up.combat.hitDice, { total: 13, remaining: 6 });

  const down = structuredClone(aurelia);
  down.combat.hitDice = { total: 12, remaining: 12 };
  levelBy(down, -1);
  assert.deepEqual(down.combat.hitDice, { total: 11, remaining: 11 });
});

test("Sara level down keeps remaining hit dice within the level so saving stays valid", () => {
  const state = structuredClone(sara);
  state.monk.replacementEntitlements = [];
  levelBy(state, -1);
  assert.equal(state.profile.level, 12);
  assert.deepEqual(state.combat.hitDice, { total: 12, remaining: 12 });
  assert.ok(state.combat.hitDice.remaining <= state.profile.level);
});

test("Sara level up adds the HP gain to current HP and raises hit dice", () => {
  const state = structuredClone(sara);
  state.monk.replacementEntitlements = [];
  levelBy(state, 1);
  assert.equal(state.profile.level, 14);
  assert.deepEqual(state.combat.hitDice, { total: 14, remaining: 14 });
  assert.equal(state.combat.hp.current, getDerivedStats(state).maxHitPoints);
});

test("Sara keeps the single-step rule and the pending level-up block", () => {
  const stepTwo = structuredClone(sara);
  stepTwo.monk.replacementEntitlements = [];
  const before = structuredClone(stepTwo);
  levelBy(stepTwo, 2);
  assert.deepEqual(stepTwo, before);

  const pending = structuredClone(sara);
  pending.monk.replacementEntitlements = [{ id: "level:14:test", type: "level-up", level: 14, consumed: false }];
  const pendingBefore = structuredClone(pending);
  levelBy(pending, 1);
  assert.deepEqual(pending, pendingBefore);
});

test("the artificer level is locked: level-adjust changes nothing", () => {
  const state = structuredClone(edvin);
  const before = structuredClone(state);
  levelBy(state, 1);
  levelBy(state, -1);
  assert.deepEqual(state, before);
  assert.equal(state.profile.level, 13);
});

test("opening a non-monk hero resets a saved edit flag; the hero stays loadable", () => {
  for (const source of [aurelia, edvin]) {
    const persisted = structuredClone(source);
    persisted.ui = { ...(persisted.ui ?? {}), abilitiesEditable: true };
    const opened = openCharacterSession(source.profile.id, () => ({
      status: "loaded",
      state: persisted,
      migrations: [],
    }));
    assert.equal(opened.status, "loaded", source.profile.id);
    assert.equal(getState().profile.id, source.profile.id);
    assert.equal(getState().ui.abilitiesEditable, false, source.profile.id);
  }
});
