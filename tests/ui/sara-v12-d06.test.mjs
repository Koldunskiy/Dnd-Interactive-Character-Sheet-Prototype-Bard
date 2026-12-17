import test from "node:test";
import assert from "node:assert/strict";
import { sara } from "../../data/sara.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import { nextCompactState } from "../../scripts/render/sara-head.js";
import {
  getSaraSkillDisplayOrder,
  SARA_SKILL_ORDER,
} from "../../scripts/render/shared/sara-skills.js";
import {
  renderProfile,
  resetProfileEditing,
  saraSkillsUiState,
} from "../../scripts/render/render-profile.js";
import { setSaraUxV12 } from "../../scripts/render/shared/sara-ux-flag.js";

test("D-06a source guard: compact header thresholds", () => {
  assert.equal(nextCompactState(false, 120), false);
  assert.equal(nextCompactState(false, 121), true);
  assert.equal(nextCompactState(true, 16), true);
  assert.equal(nextCompactState(true, 15), false);
  assert.equal(nextCompactState(true, "scroll"), true);
  assert.equal(nextCompactState(false, "scroll"), false);
});

test("D-06b source guard: Sara skill display order is unique and deterministic", () => {
  const derived = getDerivedStats(sara);
  const values = Object.fromEntries(SARA_SKILL_ORDER.map((id, index) => [id, index]));
  const first = getSaraSkillDisplayOrder(sara.skills, values);
  const second = getSaraSkillDisplayOrder(sara.skills, values);
  assert.equal(first.length, 18);
  assert.equal(new Set(first).size, 18);
  assert.deepEqual(first, second);
  assert.deepEqual([...first].sort(), [...SARA_SKILL_ORDER].sort());
});

test("D-06c source guard: profile markup differs only under V12", () => {
  const documentSnapshot = globalThis.document;
  const windowSnapshot = globalThis.window;
  globalThis.document = {
    activeElement: null,
    querySelectorAll: () => [],
    querySelector: (selector) => selector === ".page"
      ? { dataset: { characterId: "sara-velaris" } }
      : null,
  };
  globalThis.window = {
    matchMedia: () => ({
      matches: true,
      addEventListener() {},
      addListener() {},
    }),
  };
  try {
    setSaraUxV12(false);
    resetProfileEditing("sara-velaris");
    const legacy = { innerHTML: "", dataset: {}, querySelector: () => null };
    renderProfile(legacy, structuredClone(sara), getDerivedStats(sara));
    assert.doesNotMatch(legacy.innerHTML, /Показать все 18/);
    assert.doesNotMatch(legacy.innerHTML, /role="table"/);
    assert.doesNotMatch(legacy.innerHTML, /value=/);

    setSaraUxV12(true);
    resetProfileEditing("sara-velaris");
    const v12 = { innerHTML: "", dataset: {}, querySelector: () => null };
    renderProfile(v12, structuredClone(sara), getDerivedStats(sara));
    assert.match(v12.innerHTML, /Показать все 18/);
    assert.match(v12.innerHTML, /aria-expanded="false"/);
    assert.match(v12.innerHTML, /aria-controls="saraSkillsContent"/);

    setSaraUxV12(false);
    saraSkillsUiState.set("sara-velaris", { expanded: true, query: "акро" });
    resetProfileEditing("sara-velaris");
    const legacyAfterV12 = { innerHTML: "", dataset: {}, querySelector: () => null };
    renderProfile(legacyAfterV12, structuredClone(sara), getDerivedStats(sara));
    assert.doesNotMatch(legacyAfterV12.innerHTML, /Показать все 18/);
    assert.doesNotMatch(legacyAfterV12.innerHTML, /aria-controls="saraSkillsContent"/);
  } finally {
    setSaraUxV12(false);
    saraSkillsUiState.clear();
    if (documentSnapshot === undefined) delete globalThis.document;
    else globalThis.document = documentSnapshot;
    if (windowSnapshot === undefined) delete globalThis.window;
    else globalThis.window = windowSnapshot;
  }
});
