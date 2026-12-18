import test from "node:test";
import assert from "node:assert/strict";

import { character as aurelia } from "../../data/character.js";
import { sara } from "../../data/sara.js";
import { edvin } from "../../data/edvin.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import { createActionHandlers } from "../../scripts/action-handlers.js";
import { ensureCombatState } from "../../scripts/state-helpers.js";

function withConfirmingWindow(run) {
  const previousWindow = globalThis.window;
  globalThis.window = { confirm: () => true, alert: () => {} };
  try {
    return run();
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
}

test("ensureCombatState adds Bard inspiration for Aurelia and Sara but not for Edvin", () => {
  const edvinCombat = ensureCombatState(structuredClone(edvin));
  assert.equal(Object.hasOwn(edvinCombat, "bardicInspiration"), false);
  assert.equal(Object.hasOwn(ensureCombatState(structuredClone(aurelia)), "bardicInspiration"), true);
  assert.equal(Object.hasOwn(ensureCombatState(structuredClone(sara)), "bardicInspiration"), true);
});

test("repeated combat normalization does not add Bard inspiration to Edvin", () => {
  const draft = structuredClone(edvin);
  ensureCombatState(draft);
  ensureCombatState(draft);
  assert.equal(Object.hasOwn(draft.combat, "bardicInspiration"), false);
});

test("Edvin long and short rest keep combat and ui key sets", () => {
  withConfirmingWindow(() => {
    const handlers = createActionHandlers({ resetState() {} });
    for (const action of ["short-rest", "long-rest"]) {
      const draft = structuredClone(edvin);
      draft.combat.hp.current = 10;
      const combatKeys = Object.keys(draft.combat).sort();
      const uiKeys = Object.keys(draft.ui ?? {}).sort();
      handlers[action](draft, null);
      assert.deepEqual(Object.keys(draft.combat).sort(), combatKeys, action);
      assert.equal(Object.hasOwn(draft.combat, "bardicInspiration"), false, action);
      assert.deepEqual(Object.keys(draft.ui ?? {}).sort(), uiKeys, action);
    }
  });
});

test("Aurelia keeps and restores Bard inspiration on long rest", () => {
  withConfirmingWindow(() => {
    const handlers = createActionHandlers({ resetState() {} });
    const draft = structuredClone(aurelia);
    ensureCombatState(draft).bardicInspiration.current = 0;
    handlers["long-rest"](draft, null);
    const max = Number(getDerivedStats(draft).bardicInspiration?.max ?? 0);
    assert.ok(max > 0);
    assert.equal(draft.combat.bardicInspiration.current, max);
  });
});
