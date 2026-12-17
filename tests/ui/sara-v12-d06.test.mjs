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
  const skillValues = derived.skillValues ?? derived.skills ?? derived.skillMap ?? {};
  const first = getSaraSkillDisplayOrder(sara.skills, skillValues);
  const second = getSaraSkillDisplayOrder(sara.skills, skillValues);
  assert.equal(first.length, 18);
  assert.equal(new Set(first).size, 18);
  assert.deepEqual(first, second);
  assert.deepEqual([...first].sort(), [...SARA_SKILL_ORDER].sort());

  const rank = (id) => {
    const skill = (sara.skills ?? []).find((entry) => entry.id === id);
    return skill?.expertise ? 2 : skill?.proficient ? 1 : 0;
  };
  const firstRanks = first.map(rank);
  assert.deepEqual(firstRanks, [...firstRanks].sort((left, right) => right - left));
  const independent = [...SARA_SKILL_ORDER].sort((left, right) => {
    const rankDiff = rank(right) - rank(left);
    if (rankDiff !== 0) return rankDiff;
    const valueDiff = Number(skillValues[right] ?? 0) - Number(skillValues[left] ?? 0);
    if (valueDiff !== 0) return valueDiff;
    return SARA_SKILL_ORDER.indexOf(left) - SARA_SKILL_ORDER.indexOf(right);
  });
  assert.deepEqual(first, independent);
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
    assert.equal((v12.innerHTML.match(/data-sara-skill=/g) ?? []).length, 18);
    assert.doesNotMatch(v12.innerHTML, /Показать все 18|Свернуть|data-sara-skills-toggle|profile-skills-toggle/);
    assert.match(v12.innerHTML, /role="table"/);
    assert.match(v12.innerHTML, /class="stats five"/);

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
