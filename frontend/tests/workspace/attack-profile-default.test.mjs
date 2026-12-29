import test from "node:test";
import assert from "node:assert/strict";
import { getState, openCharacterSession } from "../../scripts/state.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import { resolveAttackProfileId } from "../../scripts/combat/attack-profile-eligibility.js";
import { calculateWorkspaceAttackPreview } from "../../scripts/workspace/attack-adapter.js";
import { renderAttackWorkspace } from "../../scripts/render/render-attack-workspace.js";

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
}

function attackSession() {
  return {
    workspaceType: "attack",
    currentStep: "attack-input",
    currentStepKey: "attack-input:test",
    sequenceKind: "attack-action",
    rawInputsByStep: {},
    submitting: false,
    appliedUnsaved: false,
    readOnly: false,
  };
}

const DEFAULTS = [["aurelia", "sun-blade"], ["edvin-kholt", "thunder-gauntlets"]];

for (const [characterId, expectedProfile] of DEFAULTS) {
  test(`UX-FIX-ATTACK-01: ${characterId} resolves a real default attack profile`, () => {
    openSheet(characterId);
    const profiles = getDerivedStats(getState()).attackProfiles;
    assert.equal(resolveAttackProfileId("attack-action", profiles, null, getState()), expectedProfile);
    assert.equal(resolveAttackProfileId("attack-action", profiles, "no-such", getState()), expectedProfile);
  });

  test(`UX-FIX-ATTACK-01: ${characterId} attack preview works without an explicit profile`, () => {
    openSheet(characterId);
    const preview = calculateWorkspaceAttackPreview(getState(), { rollMode: "normal", firstD20: "15", secondD20: "" });
    assert.equal(preview.ok, true, preview.reason);
  });

  test(`UX-FIX-ATTACK-01: ${characterId} attack heading does not claim an unarmed strike`, () => {
    openSheet(characterId);
    const view = renderAttackWorkspace(attackSession(), getState());
    assert.doesNotMatch(view.header, /безоружн/i);
  });
}

test("UX-FIX-ATTACK-01: the monk sheet keeps unarmed as its default profile", () => {
  openSheet("sara-velaris");
  const profiles = getDerivedStats(getState()).attackProfiles;
  assert.equal(resolveAttackProfileId("attack-action", profiles, null, getState()), "unarmed");
  assert.equal(resolveAttackProfileId("attack-action", profiles, "returnedProjectile", getState()), "unarmed");
  const preview = calculateWorkspaceAttackPreview(getState(), { rollMode: "normal", firstD20: "15", secondD20: "" });
  assert.equal(preview.ok, true, preview.reason);
  const view = renderAttackWorkspace(attackSession(), getState());
  assert.match(view.header, /безоружн/i);
});

test("UX-FIX-ATTACK-01: an explicitly chosen profile is never overridden", () => {
  openSheet("edvin-kholt");
  const preview = calculateWorkspaceAttackPreview(getState(), { profileId: "spear", rollMode: "normal", firstD20: "15", secondD20: "" });
  assert.equal(preview.ok, true, preview.reason);
  assert.equal(preview.profileId ?? "spear", "spear");
});
