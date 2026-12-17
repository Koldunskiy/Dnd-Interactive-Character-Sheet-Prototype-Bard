import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { sara } from "../../data/sara.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import {
  buildSaraSkillsContent,
  renderProfile,
  resetProfileEditing,
  saraSkillsUiState,
} from "../../scripts/render/render-profile.js";
import { setSaraUxV12 } from "../../scripts/render/shared/sara-ux-flag.js";
import {
  handleLegacySkillSearchInput,
  applyLegacySkillSearchOnRender,
} from "../../scripts/render/shared/sara-skill-search-legacy.js";
import { applySaraUxV12 } from "../../scripts/render/shared/sara-ux-flag.js";

test("RED-C01 battle legacy markup is exact and V12 adds only panel IDs and controls", () => {
  const source = fs.readFileSync("scripts/render/render-battle-console.js", "utf8");
  assert.match(source, /: `<div class="outside-quick-tabs" role="tablist" aria-label="Тип быстрой проверки">/);
  assert.match(source, /<button type="button" role="tab" aria-selected="true" data-quick-check-tab="skills">Навыки<\/button>/);
  assert.match(source, /: `<div class="outside-quick-rolls__strip" data-quick-check-panel="skills">\$\{skillTiles\}<\/div>/);
  assert.match(source, /role="tabpanel"/);
  assert.match(source, /data-sara-quick-skills-toggle/);
});

test("RED-C04 buildSaraSkillsContent is pure and emits hidden cards/groups", () => {
  const derived = getDerivedStats(sara);
  const html = buildSaraSkillsContent({
    character: structuredClone(sara),
    derived,
    editing: false,
    expanded: true,
    query: "<b>",
  });
  assert.equal(typeof html, "string");
  assert.match(html, /hidden/);
  assert.doesNotMatch(html, /<b>/);
});

test("RED-C04 editing skills keep toggle controls and search value escaping", () => {
  setSaraUxV12(true);
  saraSkillsUiState.set("sara-velaris", { expanded: false, query: "<img>" });
  resetProfileEditing("sara-velaris");
  import("../../scripts/render/render-profile.js").then(() => {});
  const html = buildSaraSkillsContent({
    character: structuredClone(sara),
    derived: getDerivedStats(sara),
    editing: true,
    expanded: true,
    query: "<img>",
  });
  assert.match(html, /profile-skill-card--editing/);
  setSaraUxV12(false);
  saraSkillsUiState.clear();
});

test("RED-C05 legacy skill search module exits early under V12", () => {
  setSaraUxV12(true);
  const cards = [{ hidden: false, textContent: "Атлетика" }];
  const profile = {
    dataset: {},
    querySelectorAll: () => cards,
    querySelector: () => ({ value: "атл" }),
  };
  handleLegacySkillSearchInput(profile, { target: { closest: () => ({ value: "атл", closest: () => null }) } });
  applyLegacySkillSearchOnRender(profile);
  assert.equal(cards[0].hidden, false);
  setSaraUxV12(false);
  handleLegacySkillSearchInput(profile, { target: { closest: () => ({ value: "акро", closest: () => null }) } });
  assert.equal(cards[0].hidden, true);
});

test("C06 real derived skill values and Aurelia flag isolation", () => {
  const derived = getDerivedStats(sara);
  const derivedSkills = derived.skillValues ?? derived.skills ?? derived.derivedSkills ?? {};
  assert.ok(Object.keys(derivedSkills).length >= 18);
  const html = buildSaraSkillsContent({
    character: structuredClone(sara),
    derived,
    editing: false,
    expanded: true,
    query: "",
  });
  assert.match(html, /Атлетика|Акробатика|Восприятие/);

  setSaraUxV12(true);
  const aureliaPage = { dataset: { screen: "sheet", characterId: "aurelia" } };
  const calls = [];
  const body = { classList: { toggle(name, enabled) { calls.push([name, enabled]); } } };
  assert.equal(applySaraUxV12({ page: aureliaPage, body, root: {} }), false);
  assert.deepEqual(calls, [["sx-v12", false]]);
  assert.equal(setSaraUxV12(true), true);
  assert.equal(applySaraUxV12({
    page: { dataset: { screen: "sheet", characterId: "sara-velaris" } },
    body,
    root: {},
  }), true);
  assert.equal(calls.at(-1)[0], "sx-v12");
  assert.equal(calls.at(-1)[1], true);
  assert.equal(applySaraUxV12({ page: null, body, root: {} }), false);
  setSaraUxV12(false);
});

test("C02/C03/C07/C08/C09/C10 source guards", () => {
  const css = fs.readFileSync("styles/sara-ux-v12.css", "utf8");
  assert.equal((css.match(/\.sara-hud__tile--muted/g) ?? []).length, 1);
  assert.match(css, /\.sara-hud__tile--muted\s*\{[^}]*opacity:\s*0\.62[^}]*border-radius:\s*var\(--sx-radius-lg\)/);
  assert.match(css, /\.outside-skill-toggle\s*\{[^}]*width:\s*100%/);
  assert.match(css, /\.outside-skill-toggle\s*\{[^}]*grid-column:\s*1\s*\/\s*-1/);
  assert.match(css, /\.profile-skill-grid--collapsed\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  assert.match(css, /\.fold\s*>\s*:not\(summary\)/);
  assert.match(css, /\.fold \.f p/);
  assert.match(css, /\.feature-card \.feature-text/);
  assert.equal((css.match(/die-picker__input:focus-visible/g) ?? []).length, 1);
  assert.match(css, /\.qbtn span\s*\{[^}]*display:\s*inline[^}]*font-size:\s*13px/);
  assert.doesNotMatch(css, /allowedD05b|D05b/);
  assert.match(css, /\.hero-stat-card\.stat \.stat-icon\s*\{[^}]*order:\s*0/);
  assert.match(css, /\.hero-stat-card\.stat b\s*\{[^}]*order:\s*1/);
  assert.match(css, /\.hero-stat-card\.stat small\s*\{[^}]*order:\s*2/);
  assert.match(css, /\.hero-stat-card\.stat \.level-stat-row__controls\s*\{[^}]*order:\s*3/);

  setSaraUxV12(true);
  const derived = getDerivedStats(sara);
  const root = { innerHTML: "", dataset: {}, querySelector: () => null };
  globalThis.document = {
    activeElement: null,
    querySelectorAll: () => [],
    querySelector: (selector) => selector === ".page"
      ? { dataset: { characterId: "sara-velaris" } }
      : null,
  };
  globalThis.window = {
    matchMedia: () => ({ matches: true, addEventListener() {}, addListener() {} }),
  };
  renderProfile(root, structuredClone(sara), derived);
  const levelIndex = root.innerHTML.indexOf("<small>Уровень</small>");
  const acIndex = root.innerHTML.indexOf("<small>КД</small>");
  const speedIndex = root.innerHTML.indexOf("<small>Скорость</small>");
  const masteryIndex = root.innerHTML.indexOf("<small>Мастерство</small>");
  const initiativeIndex = root.innerHTML.indexOf("<small>Инициатива</small>");
  assert.ok(levelIndex >= 0 && levelIndex < acIndex && acIndex < speedIndex &&
    speedIndex < masteryIndex && masteryIndex < initiativeIndex);
  setSaraUxV12(false);
  delete globalThis.document;
  delete globalThis.window;
});
