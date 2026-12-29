import test from "node:test";
import assert from "node:assert/strict";
import { getSessionContext, getState, openCharacterSession } from "../../../scripts/state.js";
import {
  commitIncomingEvent,
  previewIncomingEvent,
  readIncomingEventReceipt,
} from "../../../scripts/actions/incoming-event.js";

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

function directDamage(eventId, damage) {
  return {
    kind: "direct-damage",
    damage,
    battleId: null,
    phaseAtOpen: "outside",
    ownTurnIdAtOpen: null,
    eventId,
  };
}

for (const [characterId, label] of [["aurelia", "bard sheet"], ["edvin-kholt", "artificer sheet"]]) {
  test(`UX-FIX-DMG-01: direct incoming damage outside battle is applied on the ${label} that has no monk state`, () => {
    const context = openSheet(characterId);
    assert.equal(getState().monk, undefined);
    const hpBefore = getState().combat.hp.current;
    const request = directDamage("fix-dmg-event", "7");
    assert.equal(previewIncomingEvent(getState(), request).ok, true);
    const result = commitIncomingEvent(context, request, "fix-dmg-operation");
    assert.equal(result.status, "applied", result.reason);
    assert.equal(getState().combat.hp.current, hpBefore - 7);
    const receipt = readIncomingEventReceipt(getState(), "fix-dmg-operation");
    assert.ok(receipt);
    assert.equal(receipt.outcome.hpBefore, hpBefore);
    assert.equal(receipt.outcome.hpAfter, hpBefore - 7);
    assert.equal(getState().monk.combatAssistant.recentlyCompletedSummaries.length, 1);
  });

  test(`UX-FIX-DMG-01: replay and a conflicting reuse of the operation id stay safe on the ${label}`, () => {
    const context = openSheet(characterId);
    const hpBefore = getState().combat.hp.current;
    assert.equal(commitIncomingEvent(context, directDamage("fix-dmg-event", "5"), "fix-dmg-operation").status, "applied");
    const replay = commitIncomingEvent(getSessionContext(), directDamage("fix-dmg-event", "5"), "fix-dmg-operation");
    assert.equal(replay.status, "replayed");
    assert.equal(getState().combat.hp.current, hpBefore - 5);
    const conflict = commitIncomingEvent(getSessionContext(), directDamage("fix-dmg-event", "6"), "fix-dmg-operation");
    assert.equal(conflict.status, "rejected");
    assert.equal(getState().combat.hp.current, hpBefore - 5);
    assert.equal(getState().monk.combatAssistant.recentlyCompletedSummaries.length, 1);
  });

  test(`UX-FIX-DMG-01: a completed incoming save with damage is applied on the ${label}`, () => {
    const context = openSheet(characterId);
    const hpBefore = getState().combat.hp.current;
    const result = commitIncomingEvent(context, {
      kind: "completed-save",
      battleId: null,
      phaseAtOpen: "outside",
      ownTurnIdAtOpen: null,
      eventId: "fix-dmg-save-event",
      outcome: "failure",
      hasDamage: true,
      damage: "9",
      damageBasis: "dm-final",
      spellSaveSource: false,
      roll: { id: "dexterity", firstD20: "5", secondD20: null, rollMode: "normal", dc: "15" },
    }, "fix-dmg-save-operation");
    assert.equal(result.status, "applied", result.reason);
    assert.equal(getState().combat.hp.current, hpBefore - 9);
    assert.ok(readIncomingEventReceipt(getState(), "fix-dmg-save-operation"));
  });
}

test("UX-FIX-DMG-01: the monk sheet keeps its existing combat assistant when direct damage is applied", () => {
  const context = openSheet("sara-velaris");
  const before = structuredClone(getState().monk.combatAssistant);
  const hpBefore = getState().combat.hp.current;
  const result = commitIncomingEvent(context, directDamage("fix-dmg-monk", "4"), "fix-dmg-monk-operation");
  assert.equal(result.status, "applied", result.reason);
  assert.equal(getState().combat.hp.current, hpBefore - 4);
  const after = getState().monk.combatAssistant;
  assert.deepEqual(after.activeSequences, before.activeSequences);
  assert.deepEqual(after.pendingApplications, before.pendingApplications);
  assert.equal(after.recentlyCompletedSummaries.length, (before.recentlyCompletedSummaries ?? []).length + 1);
});
