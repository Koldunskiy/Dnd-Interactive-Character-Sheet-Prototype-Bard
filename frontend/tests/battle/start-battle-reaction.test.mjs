import test from "node:test";
import assert from "node:assert/strict";
import { executeBattleCommand } from "../../scripts/battle/battle-commands.js";
import { getActionBudget } from "../../scripts/battle/model.js";
import { getState, openCharacterSession, updateSessionState, getSessionContext } from "../../scripts/state.js";

function installFixture() {
  const storage = new Map();
  globalThis.window = {
    confirm: () => true,
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: (key) => storage.delete(key),
    },
  };
  globalThis.CustomEvent = class CustomEvent {
    constructor(type, options = {}) {
      this.type = type;
      this.detail = options.detail;
    }
  };
  globalThis.document = { dispatchEvent() {}, querySelector: () => null };
  openCharacterSession("sara-velaris", () => ({ status: "missing" }));
  return storage;
}

test("start-battle restores reaction availability for fresh start and for end-battle restart", () => {
  installFixture();

  updateSessionState(getSessionContext(), (draft) => {
    draft.ui.turn.reactionUsed = true;
    return draft;
  });

  assert.equal(getActionBudget(getState()).reactionAvailable, false);
  assert.equal(executeBattleCommand("start-battle", { rawD20: "12" }).status, "applied");
  assert.equal(getState().ui.turn.reactionUsed, false);
  assert.equal(getActionBudget(getState()).reactionAvailable, true);

  updateSessionState(getSessionContext(), (draft) => {
    draft.ui.turn.reactionUsed = true;
    return draft;
  });
  assert.equal(getActionBudget(getState()).reactionAvailable, false);

  assert.equal(executeBattleCommand("end-battle").status, "applied");
  assert.equal(getState().battleConsole.current, null);
  assert.equal(getState().ui.turn.reactionUsed, true);
  assert.equal(getActionBudget(getState()).reactionAvailable, false);

  assert.equal(executeBattleCommand("start-battle", { rawD20: "13" }).status, "applied");
  assert.equal(getState().ui.turn.reactionUsed, false);
  assert.equal(getActionBudget(getState()).reactionAvailable, true);
  assert.equal(getState().battleConsole.history.at(-1).phase, "ended");
});
