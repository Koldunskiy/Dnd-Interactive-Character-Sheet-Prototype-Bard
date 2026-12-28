import test from "node:test";
import assert from "node:assert/strict";

const persisted = new Map();
globalThis.window = {
  localStorage: {
    getItem: (key) => persisted.get(key) ?? null,
    setItem: (key, value) => persisted.set(key, value),
    removeItem: (key) => persisted.delete(key),
  },
};

const { executeBattleCommand } = await import("../../../scripts/battle/battle-commands.js");
const { getSessionContext, getState, openCharacterSession } = await import("../../../scripts/state.js");
const actions = await import("../../../scripts/actions/combat-actions.js");
const { getDerivedStats } = await import("../../../scripts/derived-stats.js");

for (const [characterId, damageDie] of [["aurelia", "8"], ["edvin-kholt", "8"]]) {
  test(`${characterId}: a full Attack action with two weapon attacks is recorded`, () => {
    persisted.clear();
    openCharacterSession(characterId, () => ({ status: "missing" }));
    assert.equal(executeBattleCommand("start-battle", { rawD20: "10" }).status, "applied");
    assert.equal(executeBattleCommand("begin-own-turn").status, "applied");
    const derived = getDerivedStats(getState());
    const [weaponId] = Object.keys(derived.attackProfiles);
    assert.ok(weaponId, "equipped weapon profile");
    const context = getSessionContext();
    const started = actions.startAttackSequence(context, { kind: "attack-action", sequenceId: `${characterId}-seq` }, `${characterId}-start`);
    assert.equal(started.status, "applied", JSON.stringify(started));
    assert.equal(getState().monk.combatAssistant.activeSequences[0].maximumAttacks, 2);
    for (const attackId of ["a1", "a2"]) {
      const outcome = actions.recordAttackOutcome(getSessionContext(), `${characterId}-seq`, attackId, {
        kind: "attack-action", profileId: weaponId, rollMode: "normal", firstD20: "15", targetArmorClass: "12",
      }, `${characterId}-${attackId}`);
      assert.equal(outcome.status, "applied", JSON.stringify(outcome));
      const damage = actions.recordAttackDamage(getSessionContext(), `${characterId}-seq`, attackId, [damageDie], `${characterId}-${attackId}-dmg`);
      assert.equal(damage.status, "applied", JSON.stringify(damage));
    }
    const third = actions.recordAttackOutcome(getSessionContext(), `${characterId}-seq`, "a3", {
      kind: "attack-action", profileId: weaponId, rollMode: "normal", firstD20: "15", targetArmorClass: "12",
    }, `${characterId}-a3`);
    assert.notEqual(third.status, "applied");
    assert.equal(executeBattleCommand("end-own-turn").status, "applied");
    assert.equal(executeBattleCommand("end-battle").status, "applied");
  });
}
