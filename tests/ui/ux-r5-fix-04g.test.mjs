import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { sara } from "../../data/sara.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import {
  renderProfile,
  resetProfileEditing,
  saraSkillsUiState,
  toggleProfileEditing,
} from "../../scripts/render/render-profile.js";
import { setSaraUxV12 } from "../../scripts/render/shared/sara-ux-flag.js";

const css = fs.readFileSync("styles/sara-ux-v12.css", "utf8");
const prefix = "body.sara-ux.sara-ux.sara-ux.sx-v11.sx-v12 ";

function parseRuleBlocks(source) {
  const blocks = [];
  let index = 0;
  while (index < source.length) {
    const brace = source.indexOf("{", index);
    if (brace === -1) break;
    let depth = 1;
    let end = brace + 1;
    while (end < source.length && depth > 0) {
      if (source[end] === "{") depth += 1;
      if (source[end] === "}") depth -= 1;
      end += 1;
    }
    blocks.push({
      prelude: source.slice(index, brace).trim(),
      body: source.slice(brace + 1, end - 1).trim(),
    });
    index = end;
  }
  return blocks;
}

function findBlocks(expectedSelectors) {
  const expected = new Set(expectedSelectors);
  return parseRuleBlocks(css).filter(({ prelude }) => {
    const selectors = prelude.split(",").map((selector) => {
      const trimmed = selector.trim();
      return trimmed.startsWith(prefix) ? trimmed.slice(prefix.length) : trimmed;
    });
    return selectors.length === expected.size &&
      new Set(selectors).size === expected.size &&
      selectors.every((selector) => expected.has(selector));
  });
}

function withSaraDom(fn) {
  const oldDocument = globalThis.document;
  const oldWindow = globalThis.window;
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
    return fn();
  } finally {
    if (oldDocument === undefined) delete globalThis.document;
    else globalThis.document = oldDocument;
    if (oldWindow === undefined) delete globalThis.window;
    else globalThis.window = oldWindow;
  }
}

test("profile source guards keep five tiles and full skill groups", () => {
  const baseTile = findBlocks([".hero-stat-card.stat"]);
  assert.equal(baseTile.length, 1);
  assert.match(baseTile[0].body, /min-height:\s*88px/);
  assert.match(baseTile[0].body, /gap:\s*4px/);
  assert.doesNotMatch(baseTile[0].body, /padding\s*:/);

  const five = findBlocks([".stats.five"]);
  assert.equal(five.length, 1);
  assert.match(five[0].body, /grid-template-columns:\s*repeat\(5,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(five[0].body, /gap:\s*3px/);

  const three = findBlocks([".stats", ".stats.three"]);
  assert.equal(three.length, 1);
  assert.match(three[0].body, /grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/);
  assert.doesNotMatch(three[0].body, /\.stats\.five/);

  const editing = findBlocks([".stats.five.stats--editing"]);
  assert.equal(editing.length, 1);
  assert.match(editing[0].body, /grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/);

  const compactTile = findBlocks([".stats.five:not(.stats--editing) .hero-stat-card.stat"]);
  assert.equal(compactTile.length, 1);
  assert.match(compactTile[0].body, /min-height:\s*64px/);
  assert.match(compactTile[0].body, /padding:\s*6px 0/);
  assert.match(compactTile[0].body, /gap:\s*2px/);

  const compactIcons = findBlocks([
    ".stats.five:not(.stats--editing) .hero-stat-card.stat .stat-icon",
    ".stats.five:not(.stats--editing) .hero-stat-card.stat .stat-icon svg",
    ".stats.five:not(.stats--editing) .hero-stat-card.stat .stat-icon .i",
  ]);
  assert.equal(compactIcons.length, 1);
  assert.match(compactIcons[0].body, /width:\s*16px/);
  assert.match(compactIcons[0].body, /height:\s*16px/);

  assert.equal(findBlocks([".stats.five .hero-stat-card.stat"]).length, 0);

  const labels = findBlocks([".stats.five .hero-stat-card.stat small"]);
  assert.equal(labels.length, 1);
  assert.match(labels[0].body, /font-size:\s*11px/);
  assert.match(labels[0].body, /white-space:\s*nowrap/);

  const skillGrid = findBlocks([".profile-skill-grid"]);
  assert.equal(skillGrid.length, 1);
  assert.match(skillGrid[0].body, /grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.doesNotMatch(css, /profile-skill-grid--collapsed|profile-skills-toggle|Показать все 18|Свернуть/);
});

test("profile render changes only stats editing class under V12", () => {
  try {
    setSaraUxV12(true);
    resetProfileEditing("sara-velaris");
    const clone = structuredClone(sara);
    clone.ui = { ...(clone.ui ?? {}), abilitiesEditable: true };
    const derived = getDerivedStats(clone);
    const normal = { innerHTML: "", dataset: {}, querySelector: () => null };
    withSaraDom(() => renderProfile(normal, clone, derived));
    assert.match(normal.innerHTML, /class="stats five"/);
    assert.doesNotMatch(normal.innerHTML, /class="stats five stats--editing"/);
    assert.equal((normal.innerHTML.match(/data-sara-skill=/g) ?? []).length, 18);
    assert.doesNotMatch(normal.innerHTML, /Показать все 18|Свернуть|data-sara-skills-toggle|profile-skills-toggle/);

    toggleProfileEditing("sara-velaris");
    const editing = { innerHTML: "", dataset: {}, querySelector: () => null };
    withSaraDom(() => renderProfile(editing, clone, derived));
    assert.match(editing.innerHTML, /class="stats five stats--editing"/);
    assert.equal((editing.innerHTML.match(/profile-skill-card--editing/g) ?? []).length, 18);

    setSaraUxV12(false);
    resetProfileEditing("sara-velaris");
    const legacy = { innerHTML: "", dataset: {}, querySelector: () => null };
    withSaraDom(() => renderProfile(legacy, clone, derived));
    assert.match(legacy.innerHTML, /class="stats five"/);
    assert.doesNotMatch(legacy.innerHTML, /stats--editing/);
  } finally {
    setSaraUxV12(false);
    resetProfileEditing("sara-velaris");
    saraSkillsUiState.clear();
  }
});

test("legacy flag never enables stats editing mode and stale skill state stays full", () => {
  try {
    setSaraUxV12(false);
    toggleProfileEditing("sara-velaris");
    const clone = structuredClone(sara);
    clone.ui = { ...(clone.ui ?? {}), abilitiesEditable: true };
    const root = { innerHTML: "", dataset: {}, querySelector: () => null };
    withSaraDom(() => renderProfile(root, clone, getDerivedStats(clone)));
    assert.match(root.innerHTML, /class="stats five"/);
    assert.doesNotMatch(root.innerHTML, /stats--editing/);

    setSaraUxV12(true);
    resetProfileEditing("sara-velaris");
    for (const staleState of [
      { expanded: false, query: "" },
      { expanded: true, query: "" },
    ]) {
      saraSkillsUiState.set("sara-velaris", staleState);
      const staleRoot = { innerHTML: "", dataset: {}, querySelector: () => null };
      withSaraDom(() => renderProfile(staleRoot, clone, getDerivedStats(clone)));
      assert.equal((staleRoot.innerHTML.match(/data-sara-skill=/g) ?? []).length, 18);
      assert.equal((staleRoot.innerHTML.match(/<section class="profile-skill-group"/g) ?? []).length, 5);
      assert.doesNotMatch(staleRoot.innerHTML, /data-sara-skills-toggle|Показать все 18|Свернуть/);
    }

    toggleProfileEditing("sara-velaris");
    const editingRoot = { innerHTML: "", dataset: {}, querySelector: () => null };
    withSaraDom(() => renderProfile(editingRoot, clone, getDerivedStats(clone)));
    assert.match(editingRoot.innerHTML, /stats--editing/);
    toggleProfileEditing("sara-velaris");
    resetProfileEditing("sara-velaris");
    const normalRoot = { innerHTML: "", dataset: {}, querySelector: () => null };
    withSaraDom(() => renderProfile(normalRoot, clone, getDerivedStats(clone)));
    assert.match(normalRoot.innerHTML, /class="stats five"/);
    assert.doesNotMatch(normalRoot.innerHTML, /stats--editing/);
    assert.equal((normalRoot.innerHTML.match(/profile-skill-card--button/g) ?? []).length, 18);
    assert.doesNotMatch(normalRoot.innerHTML, /profile-skill-card--editing|data-sara-skills-toggle|Показать все 18/);
  } finally {
    setSaraUxV12(false);
    resetProfileEditing("sara-velaris");
    saraSkillsUiState.clear();
  }
});
