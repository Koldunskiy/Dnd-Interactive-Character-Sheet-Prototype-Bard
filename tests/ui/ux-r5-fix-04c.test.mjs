import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { sara } from "../../data/sara.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import {
  buildSaraSkillsContent,
  bindSaraV12SkillDisclosure,
  renderProfile,
  resetProfileEditing,
  saraSkillsUiState,
  toggleProfileEditing,
} from "../../scripts/render/render-profile.js";
import {
  applySaraUxV12,
  setSaraUxV12,
} from "../../scripts/render/shared/sara-ux-flag.js";
import {
  handleLegacySkillSearchInput,
  applyLegacySkillSearchOnRender,
} from "../../scripts/render/shared/sara-skill-search-legacy.js";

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

function fakeProfileRoot(initialContent) {
  const listeners = {};
  const input = {
    value: "",
    closest: (selector) => selector === "[data-sara-skill-search]" ? input : null,
  };
  const toggle = {
    textContent: "Показать все 18",
    attrs: {},
    closest: (selector) => selector === "[data-sara-skills-toggle]" ? toggle : null,
    setAttribute(name, value) { this.attrs[name] = String(value); },
  };
  const content = { innerHTML: initialContent };
  const root = {
    dataset: {},
    listeners,
    addEventListener(type, handler) { listeners[type] = handler; },
    contains() { return true; },
    querySelector(selector) {
      if (selector === "[data-sara-skill-search]") return input;
      if (selector === "[data-sara-skills-toggle]") return toggle;
      if (selector === "[data-sara-skills-content]") return content;
      return null;
    },
  };
  return { root, input, toggle, content };
}

test("C-01 battle legacy markup source guard and V12 additions", () => {
  const source = fs.readFileSync("scripts/render/render-battle-console.js", "utf8");
  assert.match(source, /: `<div class="outside-quick-tabs" role="tablist" aria-label="Тип быстрой проверки">/);
  assert.match(source, /<button type="button" role="tab" aria-selected="true" data-quick-check-tab="skills">Навыки<\/button>/);
  assert.match(source, /: `<div class="outside-quick-rolls__strip" data-quick-check-panel="skills">\$\{skillTiles\}<\/div>/);
  assert.match(source, /role="tabpanel"/);
  assert.match(source, /data-sara-quick-skills-toggle/);
});

test("C-04 buildSaraSkillsContent filters by skill name and edits explicitly", () => {
  const derived = getDerivedStats(sara);
  const acro = buildSaraSkillsContent({
    character: structuredClone(sara),
    derived,
    editing: false,
    expanded: true,
    query: "акро",
  });
  assert.match(acro, /data-sara-skill="acrobatics"/);
  assert.doesNotMatch(acro.match(/<button[^>]*data-sara-skill="acrobatics"/)?.[0] ?? "", /\ hidden/);
  const acroCards = acro.match(/<(?:button|div)[^>]*data-sara-skill=/g) ?? [];
  const acroHiddenCards = acro.match(/<(?:button|div)[^>]* hidden[^>]*data-sara-skill=/g) ?? [];
  assert.equal(acroCards.length, 18);
  assert.equal(acroHiddenCards.length, 17);
  assert.equal((acro.match(/<section class="profile-skill-group" hidden/g) ?? []).length, 4);

  const владение = buildSaraSkillsContent({
    character: structuredClone(sara),
    derived,
    editing: false,
    expanded: true,
    query: "вла",
  });
  assert.equal((владение.match(/<button[^>]* hidden[^>]*data-sara-skill=/g) ?? []).length, 18);

  const editing = buildSaraSkillsContent({
    character: structuredClone(sara),
    derived,
    editing: true,
    expanded: true,
    query: "акро",
  });
  assert.match(editing, /profile-skill-card--editing/);
  assert.match(editing, /skill-toggle-btn/);
});

test("C-04/D-02 fake-root disclosure click and editing rerender stay delegated", () => {
  try {
    setSaraUxV12(true);
    resetProfileEditing("sara-velaris");
    saraSkillsUiState.set("sara-velaris", { expanded: false, query: "" });
    const saraClone = structuredClone(sara);
    saraClone.ui = { ...(saraClone.ui ?? {}), abilitiesEditable: true };
    const derived = getDerivedStats(saraClone);
    const initial = buildSaraSkillsContent({
      character: saraClone,
      derived,
      editing: false,
      expanded: false,
      query: "",
    });
    const { root, input, toggle, content } = fakeProfileRoot(initial);
    bindSaraV12SkillDisclosure(root, saraClone, derived);
  root.listeners.click({
    target: {
      closest: (selector) => selector === "[data-sara-skills-toggle]" ? toggle : null,
    },
  });
  assert.equal(toggle.attrs["aria-expanded"], "true");
  assert.equal(toggle.textContent, "Свернуть");
  assert.equal((content.innerHTML.match(/<section class="profile-skill-group"/g) ?? []).length, 5);
  root.listeners.click({
    target: {
      closest: (selector) => selector === "[data-sara-skills-toggle]" ? toggle : null,
    },
  });
  assert.equal(toggle.attrs["aria-expanded"], "false");
  assert.equal(toggle.textContent, "Показать все 18");

  input.value = "акро";
  root.listeners.input({
    target: {
      closest: (selector) => selector === "[data-sara-skill-search]" ? input : null,
    },
  });
  assert.equal(saraSkillsUiState.get("sara-velaris").query, "акро");
  assert.match(content.innerHTML, /data-sara-skill="acrobatics"/);
  assert.doesNotMatch(content.innerHTML, /profile-skill-card--editing/);

  toggle.attrs["aria-expanded"] = "false";
  toggle.textContent = "Показать все 18";
  root.listeners.click({
    target: {
      closest: (selector) => selector === "[data-sara-skills-toggle]" ? toggle : null,
    },
  });
  assert.equal(input.value, "");
  assert.equal(saraSkillsUiState.get("sara-velaris").query, "");
  assert.equal(toggle.attrs["aria-expanded"], "false");
  assert.equal(toggle.textContent, "Показать все 18");

    toggleProfileEditing("sara-velaris");
    bindSaraV12SkillDisclosure(root, saraClone, derived);
    input.value = "акро";
    root.listeners.input({
      target: {
        closest: (selector) => selector === "[data-sara-skill-search]" ? input : null,
      },
    });
    assert.equal((content.innerHTML.match(/profile-skill-card--editing/g) ?? []).length, 18);
    assert.equal((content.innerHTML.match(/class="skill-toggle-btn(?: |")/g) ?? []).length, 36);
    assert.match(content.innerHTML, /data-sara-skill="acrobatics"/);
    assert.equal((content.innerHTML.match(/profile-skill-card--editing" hidden/g) ?? []).length, 17);

    const newToggle = {
      textContent: "Показать все 18",
      attrs: {},
      closest: (selector) => selector === "[data-sara-skills-toggle]" ? newToggle : null,
      setAttribute(name, value) { this.attrs[name] = String(value); },
    };
    root.querySelector = (selector) => {
      if (selector === "[data-sara-skill-search]") return input;
      if (selector === "[data-sara-skills-toggle]") return newToggle;
      if (selector === "[data-sara-skills-content]") return content;
      return null;
    };
    toggleProfileEditing("sara-velaris");
    bindSaraV12SkillDisclosure(root, saraClone, derived);
    input.value = "";
    saraSkillsUiState.set("sara-velaris", { expanded: false, query: "" });
    root.listeners.click({
      target: {
        closest: (selector) => selector === "[data-sara-skills-toggle]" ? newToggle : null,
      },
    });
    assert.equal(newToggle.attrs["aria-expanded"], "true");
  } finally {
    setSaraUxV12(false);
    resetProfileEditing("sara-velaris");
    saraSkillsUiState.clear();
  }
});

test("C-05 renderProfile preserves query and editing skill markup", () => {
  setSaraUxV12(true);
  saraSkillsUiState.set("sara-velaris", { expanded: false, query: "акро" });
  resetProfileEditing("sara-velaris");
  withSaraDom(() => {
    const derived = getDerivedStats(sara);
    const root = { innerHTML: "", dataset: {}, querySelector: () => null };
    renderProfile(root, structuredClone(sara), derived);
    assert.match(root.innerHTML, /value="акро"/);
    assert.match(root.innerHTML, /<button[^>]* hidden[^>]*data-sara-skill=/);
  });

  toggleProfileEditing("sara-velaris");
  saraSkillsUiState.set("sara-velaris", { expanded: false, query: "акро" });
  withSaraDom(() => {
    const derived = getDerivedStats(sara);
    const root = { innerHTML: "", dataset: {}, querySelector: () => null };
    renderProfile(root, structuredClone(sara), derived);
    assert.match(root.innerHTML, /value="акро"/);
    assert.equal((root.innerHTML.match(/profile-skill-card--editing/g) ?? []).length, 18);
    assert.equal((root.innerHTML.match(/skill-toggle-btn/g) ?? []).length >= 36, true);
    assert.doesNotMatch(root.innerHTML, /Показать все 18/);
  });
  setSaraUxV12(false);
  resetProfileEditing("sara-velaris");
  saraSkillsUiState.clear();
});

test("C-05 legacy skill search module exits early under V12", () => {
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

});
