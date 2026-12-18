import test from "node:test";
import assert from "node:assert/strict";
import { sara } from "../../data/sara.js";
import { character as aurelia } from "../../data/character.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import {
  getSaraProfileTags,
  renderProfile,
  toggleProfileEditing,
  resetProfileEditing,
} from "../../scripts/render/render-profile.js";
import { setSaraUxV12 } from "../../scripts/render/shared/sara-ux-flag.js";

function withProfileDom(fn) {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const page = { dataset: { characterId: "sara-velaris" } };
  globalThis.document = {
    activeElement: null,
    querySelectorAll: () => [],
    querySelector: (selector) => selector === ".page" ? page : null,
  };
  globalThis.window = {
    matchMedia: () => ({ matches: true, addEventListener() {}, addListener() {} }),
  };
  try {
    return fn();
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
}

function renderSara() {
  const state = structuredClone(sara);
  resetProfileEditing("sara-velaris");
  const root = { innerHTML: "" };
  renderProfile(root, state, getDerivedStats(state));
  return { state, root };
}

test("S4: Sara profile tags, header, stats and ability table use target markup", () => {
  withProfileDom(() => {
    assert.deepEqual(getSaraProfileTags(sara.profile), [
      "Юань-ти",
      "Монах · Открытая ладонь",
      "Преступник",
      "Хаотично-нейтральное",
    ]);
    const { root } = renderSara();
    assert.match(root.innerHTML, /<div class="head sara-tab-heading"/);
    assert.equal((root.innerHTML.match(/data-action="toggle-profile-edit"/g) ?? []).length, 1);
    assert.equal((root.innerHTML.match(/<span class="tag">/g) ?? []).length, 0,
      "profile tags moved to the pinned header");
    assert.equal((root.innerHTML.match(/<div class="hero-stat-card stat">/g) ?? []).length, 7);
    assert.match(root.innerHTML, /<thead><tr class="colh">/);
    assert.equal((root.innerHTML.match(/<tr class="profile-ability-row"/g) ?? []).length, 6);
    assert.equal((root.innerHTML.match(/class="(?:prof )?profile-ability-roll"/g) ?? []).length, 12);
  });
});

test("S4: Sara skills, passives and disclosure blocks use target markup", () => {
  withProfileDom(() => {
    const { root } = renderSara();
    assert.match(root.innerHTML, /<h2>Навыки<\/h2>/);
    assert.match(root.innerHTML, /<input type="search" data-sara-skill-search/);
    assert.doesNotMatch(root.innerHTML, /<label[^>]*>[\s\S]*data-sara-skill-search/);
    assert.equal((root.innerHTML.match(/class="profile-skill-card profile-skill-card--button"/g) ?? []).length, 18);
    assert.doesNotMatch(root.innerHTML, /<p class="note profile-passives"/);
    assert.match(root.innerHTML, /Пассивные чувства/);
    assert.match(root.innerHTML, /<h2>Подробнее<\/h2>/);
    for (const summary of [/Раса:/, /Предыстория:/, /Черты и умения \(\d+\)/]) {
      assert.match(root.innerHTML, summary);
    }
    const folds = [...root.innerHTML.matchAll(/<details class="fold"[^>]*>[\s\S]*?<\/details>/g)];
    assert.equal(folds.length, 3);
    for (const fold of folds) assert.doesNotMatch(fold[0], /\bopen\b/);
  });
});

test("S4: editing controls and Aurelia branch remain intact", () => {
  withProfileDom(() => {
    const { state, root } = renderSara();
    toggleProfileEditing("sara-velaris");
    const editingRoot = { innerHTML: "" };
    renderProfile(editingRoot, state, getDerivedStats(state));
    assert.equal((editingRoot.innerHTML.match(/data-action="level-adjust"/g) ?? []).length, 2);
    assert.doesNotMatch(editingRoot.innerHTML, /profile-skill-card--button/);
    assert.ok((editingRoot.innerHTML.match(/data-action="skill-toggle"/g) ?? []).length >= 36);
  });
  withProfileDom(() => {
    const previousDocument = globalThis.document;
    globalThis.document = {
      activeElement: null,
      querySelectorAll: () => [],
      querySelector: (selector) => selector === ".page" ? { dataset: { characterId: "aurelia" } } : null,
    };
    try {
      const root = { innerHTML: "" };
      setSaraUxV12(true);
      renderProfile(root, structuredClone(aurelia), getDerivedStats(aurelia));
      assert.match(root.innerHTML, /role="table"/);
      assert.equal((root.innerHTML.match(/role="rowheader"/g) ?? []).length, 6);
      assert.equal((root.innerHTML.match(/role="columnheader"/g) ?? []).length, 3);
      assert.equal((root.innerHTML.match(/role="cell"/g) ?? []).length, 12);
      assert.doesNotMatch(root.innerHTML, /profile-skill-card--button|data-open-character-roll/);
    } finally {
      setSaraUxV12(false);
      globalThis.document = previousDocument;
    }
  });
});
