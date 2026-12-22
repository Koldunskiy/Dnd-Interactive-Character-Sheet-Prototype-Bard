import test from "node:test";
import assert from "node:assert/strict";

import { character as aurelia } from "../../data/character.js";
import { sara } from "../../data/sara.js";
import { edvin } from "../../data/edvin.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";

let confirmAnswer = true;
globalThis.window = {
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  confirm: () => confirmAnswer,
  alert() {},
};

const { createActionHandlers } = await import("../../scripts/action-handlers.js");
const actions = createActionHandlers({ resetState: () => {} });
const adjust = (state, abilityId, delta) =>
  actions["ability-adjust"](state, { dataset: { abilityId, delta: String(delta) } });
const editable = (base) => {
  const state = structuredClone(base);
  state.ui = { ...(state.ui ?? {}), abilitiesEditable: true };
  return state;
};

test("every ability can be adjusted for the bard, the artificer and the monk", () => {
  const bard = editable(aurelia);
  adjust(bard, "dexterity", 1);
  assert.equal(bard.abilities.dexterity, aurelia.abilities.dexterity + 1);
  adjust(bard, "intelligence", -1);
  assert.equal(bard.abilities.intelligence, aurelia.abilities.intelligence - 1);

  const artificer = editable(edvin);
  adjust(artificer, "intelligence", 1);
  assert.equal(artificer.abilities.intelligence, 21);

  const monk = editable(sara);
  adjust(monk, "dexterity", -1);
  assert.equal(monk.abilities.dexterity, 19);
  adjust(monk, "wisdom", 1);
  assert.equal(monk.abilities.wisdom, 19);
});

test("adjust keeps its limits and its editable gate", () => {
  const bard = editable(aurelia);
  bard.abilities.strength = 8;
  adjust(bard, "strength", -1);
  assert.equal(bard.abilities.strength, 8);
  bard.abilities.strength = 30;
  adjust(bard, "strength", 1);
  assert.equal(bard.abilities.strength, 30);

  const locked = structuredClone(aurelia);
  locked.ui.abilitiesEditable = false;
  const before = structuredClone(locked);
  adjust(locked, "dexterity", 1);
  assert.deepEqual(locked, before);

  const unknown = editable(aurelia);
  const unknownBefore = structuredClone(unknown);
  adjust(unknown, "luck", 1);
  assert.deepEqual(unknown, unknownBefore);
});

test("constitution changes shift the fixed max HP by the modifier change times the level", () => {
  const up = editable(aurelia);
  const modBefore = getDerivedStats(up).abilityModifiers.constitution;
  adjust(up, "constitution", 1);
  const modAfter = getDerivedStats(up).abilityModifiers.constitution;
  assert.equal(modAfter - modBefore, 1);
  assert.equal(up.combat.hp.maxOverride, 111 + 12);
  assert.equal(getDerivedStats(up).maxHitPoints, 123);
  assert.equal(up.combat.hp.current, 123);

  const down = editable(aurelia);
  const downModBefore = getDerivedStats(down).abilityModifiers.constitution;
  adjust(down, "constitution", -1);
  const shift = (getDerivedStats(down).abilityModifiers.constitution - downModBefore) * 12;
  assert.equal(down.combat.hp.maxOverride, 111 + shift);
  assert.ok(down.combat.hp.current <= getDerivedStats(down).maxHitPoints);

  const same = editable(aurelia);
  same.abilities.constitution = 14;
  same.combat.hp.maxOverride = 90;
  same.combat.hp.current = 90;
  adjust(same, "constitution", 1);
  assert.equal(same.abilities.constitution, 15);
  assert.equal(same.combat.hp.maxOverride, 90);
});

test("a non-constitution change leaves HP alone", () => {
  const state = editable(aurelia);
  state.combat.hp.current = 40;
  adjust(state, "dexterity", 1);
  assert.equal(state.combat.hp.maxOverride, 111);
  assert.equal(state.combat.hp.current, 40);
});

test("abilities-reset restores the hero defaults and recalculates HP", () => {
  confirmAnswer = true;
  const state = editable(aurelia);
  adjust(state, "constitution", 1);
  adjust(state, "dexterity", -2);
  actions["abilities-reset"](state);
  assert.deepEqual(state.abilities, aurelia.abilities);
  assert.equal(state.combat.hp.maxOverride, 111);
  assert.equal(state.combat.hp.current, 111);

  const monk = editable(sara);
  adjust(monk, "dexterity", -1);
  adjust(monk, "wisdom", 2);
  actions["abilities-reset"](monk);
  assert.deepEqual(monk.abilities, sara.abilities);
});

test("abilities-reset changes only the abilities and HP", () => {
  confirmAnswer = true;
  const state = editable(edvin);
  state.abilities.intelligence = 12;
  const before = structuredClone(state);
  actions["abilities-reset"](state);
  assert.deepEqual(state.abilities, edvin.abilities);
  const rest = (value) => {
    const copy = structuredClone(value);
    delete copy.abilities;
    delete copy.combat;
    return copy;
  };
  assert.deepEqual(rest(state), rest(before));
});

test("abilities-reset does nothing when cancelled, unchanged or locked", () => {
  const changed = editable(aurelia);
  adjust(changed, "dexterity", -1);
  confirmAnswer = false;
  const cancelledBefore = structuredClone(changed);
  assert.equal(actions["abilities-reset"](changed), false);
  assert.deepEqual(changed, cancelledBefore);

  confirmAnswer = true;
  const same = editable(aurelia);
  const sameBefore = structuredClone(same);
  assert.equal(actions["abilities-reset"](same), false);
  assert.deepEqual(same, sameBefore);

  const locked = structuredClone(aurelia);
  locked.ui.abilitiesEditable = false;
  locked.abilities.dexterity = 10;
  const lockedBefore = structuredClone(locked);
  assert.equal(actions["abilities-reset"](locked), false);
  assert.deepEqual(locked, lockedBefore);
});
