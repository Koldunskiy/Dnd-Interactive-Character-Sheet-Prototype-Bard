import test from "node:test";
import assert from "node:assert/strict";
import { getSessionContext, getState, openCharacterSession, updateSessionState } from "../../scripts/state.js";
import { receiveSaraExternalHealing, changeSaraCurrency } from "../../scripts/actions/sara-functional.js";
import { renderCommandWorkspace } from "../../scripts/render/render-command-workspace.js";

function openSheet(characterId) {
  globalThis.window = {
    localStorage: {
      values: new Map(),
      getItem(key) { return this.values.get(key) ?? null; },
      setItem(key, value) { this.values.set(key, value); },
      removeItem(key) { this.values.delete(key); },
    },
  };
  const opened = openCharacterSession(characterId, () => ({ status: "missing" }));
  assert.equal(opened.status, "missing");
  return getSessionContext();
}

function wound(context, amount) {
  const result = updateSessionState(context, (draft) => {
    draft.combat.hp.current -= amount;
    return draft;
  });
  assert.equal(result.status, "applied");
}

function commandSession(scenarioId, rawInput = {}) {
  return {
    workspaceType: "command",
    scenarioId,
    currentStep: "command-input",
    currentStepKey: `command:${scenarioId}`,
    command: { titleRu: "Тест", availability: { enabled: true, canSpend: true } },
    rawInputsByStep: { [`command:${scenarioId}`]: rawInput },
  };
}

const NON_MONK = [["aurelia", "bard sheet"], ["edvin-kholt", "artificer sheet"]];

for (const [characterId, label] of NON_MONK) {
  test(`UX-FIX-NONMONK-01: external healing is applied once on the ${label}`, () => {
    const context = openSheet(characterId);
    const maxHp = getState().combat.hp.current;
    wound(context, 20);
    const request = { id: "heal-op", amount: "8", source: "", confirmed: true };
    const applied = receiveSaraExternalHealing(getSessionContext(), request);
    assert.equal(applied.status, "applied", applied.reason);
    assert.equal(getState().combat.hp.current, maxHp - 12);
    assert.equal(applied.outcome.usefulHealing, 8);
    assert.ok(getState().monk.functionalRuntime.operations["heal-op"]);
    const replay = receiveSaraExternalHealing(getSessionContext(), request);
    assert.equal(replay.status, "replayed");
    assert.equal(getState().combat.hp.current, maxHp - 12);
  });

  test(`UX-FIX-NONMONK-01: external healing never exceeds maximum HP on the ${label}`, () => {
    const context = openSheet(characterId);
    const maxHp = getState().combat.hp.current;
    wound(context, 5);
    const applied = receiveSaraExternalHealing(getSessionContext(), { id: "heal-cap", amount: "50", source: "", confirmed: true });
    assert.equal(applied.status, "applied", applied.reason);
    assert.equal(applied.outcome.usefulHealing, 5);
    assert.equal(getState().combat.hp.current, maxHp);
  });

  test(`UX-FIX-NONMONK-01: Sara-only operations stay rejected on the ${label}`, () => {
    const context = openSheet(characterId);
    const before = structuredClone(getState().inventory);
    const result = changeSaraCurrency(context, {
      id: "currency-op",
      mode: "set",
      amounts: { cp: 1, sp: 1, ep: 1, gp: 1, pp: 1 },
    });
    assert.equal(result.status, "rejected");
    assert.deepEqual(getState().inventory, before);
  });

  test(`UX-FIX-NONMONK-01: command forms render on the ${label} without monk data`, () => {
    openSheet(characterId);
    assert.equal(getState().monk, undefined);
    const healing = renderCommandWorkspace(commandSession("external-healing"), getState());
    assert.match(healing.body, /data-workspace-field="amount"|name="amount"/);
    assert.doesNotMatch(healing.body, /Сару/);
    assert.doesNotMatch(healing.header, /data-workspace-ki/);
    const roll = renderCommandWorkspace(
      commandSession("character-roll", { kind: "ability-check", id: "strength" }), getState());
    assert.match(roll.body, /name="firstD20"/);
  });
}

test("UX-FIX-NONMONK-01: the monk sheet keeps its ki readout and its external healing", () => {
  const context = openSheet("sara-velaris");
  const maxHp = getState().combat.hp.current;
  wound(context, 20);
  const applied = receiveSaraExternalHealing(getSessionContext(), { id: "heal-sara", amount: "8", source: "", confirmed: true });
  assert.equal(applied.status, "applied", applied.reason);
  assert.equal(getState().combat.hp.current, maxHp - 12);
  const healing = renderCommandWorkspace(commandSession("external-healing"), getState());
  assert.match(healing.header, /data-workspace-ki/);
  assert.doesNotMatch(healing.body, /Сару/);
});