import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { character as aurelia } from "../../data/character.js";
import { sara } from "../../data/sara.js";
import { edvin } from "../../data/edvin.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import { defaultPinIds, resetHeroOpenState } from "../../scripts/hero-sections.js";
import * as profileModule from "../../scripts/render/render-profile.js";
import { resolveLoreBiography } from "../../scripts/render/render-lore.js";
import { isSaraUxV12, setSaraUxV12 } from "../../scripts/render/shared/sara-ux-flag.js";

const { renderProfile, resetProfileEditing, toggleProfileEditing, collectProfileFeatureEntries } = profileModule;
const css = fs.readFileSync("styles/sara-ux-sheet-tab.css", "utf8");
const appSource = fs.readFileSync("scripts/app.js", "utf8");
const PINS_KEY = "character-sheet:hero-pins:v1";

function renderPart(character, part, { editing = false, pins = null } = {}) {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const storageDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const previousV12 = isSaraUxV12();
  setSaraUxV12(true);
  resetHeroOpenState();
  globalThis.document = {
    activeElement: null,
    querySelectorAll: () => [],
    querySelector: (selector) => selector === ".page"
      ? { dataset: { characterId: character.profile.id } }
      : null,
  };
  globalThis.window = {
    matchMedia: () => ({ matches: true, addEventListener() {}, addListener() {} }),
  };
  if (pins) {
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      writable: true,
      value: { getItem: (key) => (key === PINS_KEY ? JSON.stringify(pins) : null), setItem() {} },
    });
  }
  try {
    resetProfileEditing(character.profile.id);
    if (editing) toggleProfileEditing(character.profile.id);
    const root = { innerHTML: "" };
    renderProfile(root, structuredClone(character), getDerivedStats(character), part ? { part } : undefined);
    return root.innerHTML;
  } finally {
    resetProfileEditing(character.profile.id);
    setSaraUxV12(previousV12);
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    if (pins) {
      if (storageDescriptor) Object.defineProperty(globalThis, "localStorage", storageDescriptor);
      else delete globalThis.localStorage;
    }
  }
}

const CHARACTERS = [aurelia, sara, edvin];

test("the hero summary renders the four sections in order, without the old heading, passives and short story", () => {
  for (const character of CHARACTERS) {
    const id = character.profile.id;
    const summary = renderPart(character, "summary");
    const keys = [...summary.matchAll(/data-hero-section="(pin|path|about|lore)"/g)].map((match) => match[1]);
    assert.deepEqual(keys, ["pin", "path", "about", "lore"], id);
    assert.match(summary, /data-hero-section="pin"[^>]*open/, id);
    assert.doesNotMatch(summary, /<h2>Герой<\/h2>/, id);
    assert.doesNotMatch(summary, /profile-passives-heading/, id);
    assert.doesNotMatch(summary, /class="stats three/, id);
    assert.doesNotMatch(summary, /hero-story/, id);
    assert.match(summary, /<div class="stats five/, id);
    assert.match(summary, /level-stat-card/, id);
  }
});

test("sheet and default parts do not render the hero sections", () => {
  for (const character of CHARACTERS) {
    assert.doesNotMatch(renderPart(character, "sheet"), /hero-sec/, character.profile.id);
    assert.doesNotMatch(renderPart(character, undefined), /hero-sec/, character.profile.id);
  }
});

test("feature entries are unique, come from the class first and default pins skip spellcasting", () => {
  for (const character of CHARACTERS) {
    const id = character.profile.id;
    const entries = collectProfileFeatureEntries(character, getDerivedStats(character));
    assert.ok(entries.length > 0, `${id} has feature entries`);
    assert.equal(new Set(entries.map((entry) => entry.id)).size, entries.length, `${id} ids are unique`);
    const defaults = defaultPinIds(entries);
    assert.ok(defaults.length >= 1 && defaults.length <= 3, `${id} has one to three default pins`);
    for (const pinId of defaults) {
      const entry = entries.find((item) => item.id === pinId);
      assert.equal(entry.source, "class", id);
      assert.doesNotMatch(entry.name, /Использование заклинаний/, id);
    }
    assert.match(renderPart(character, "summary"), new RegExp(`${defaults.length} закреплено`), id);
  }
});

test("Aurelia pins the same three features as the approved template", () => {
  const entries = collectProfileFeatureEntries(aurelia, getDerivedStats(aurelia));
  const names = defaultPinIds(entries).map((pinId) => entries.find((entry) => entry.id === pinId).name);
  assert.deepEqual(names, ["Вдохновение барда", "Мастер на все руки", "Песнь отдыха"]);
});

test("stored pins replace the defaults and an empty list shows the empty state", () => {
  const entries = collectProfileFeatureEntries(aurelia, getDerivedStats(aurelia));
  const chosen = entries.find((entry) => entry.source === "class" && !/Использование заклинаний/.test(entry.name));
  const one = renderPart(aurelia, "summary", { pins: { [aurelia.profile.id]: [chosen.id] } });
  assert.match(one, /1 закреплено/);
  const none = renderPart(aurelia, "summary", { pins: { [aurelia.profile.id]: [] } });
  assert.match(none, /0 закреплено/);
  assert.match(none, /Пока ничего не закреплено/);
});

test("the path section shows the level, the next level and ability score levels", () => {
  for (const character of CHARACTERS) {
    const level = Number(character.profile.level);
    const summary = renderPart(character, "summary");
    assert.match(summary, new RegExp(`Уровень ${level} из 20`), character.profile.id);
    assert.match(summary, /hero-lv--now/, character.profile.id);
    assert.match(summary, /Прирост характеристик/, character.profile.id);
  }
});

test("the about section carries race, background and the passives that left the hero page", () => {
  assert.match(renderPart(aurelia, "summary"), /Тифлинг · Артист/);
  for (const character of CHARACTERS) {
    const summary = renderPart(character, "summary");
    assert.match(summary, /Пассивные чувства/, character.profile.id);
    assert.match(summary, /<small>Восприятие<\/small>/, character.profile.id);
  }
  for (const character of [aurelia, sara]) {
    const summary = renderPart(character, "summary");
    assert.match(summary, /<small>Проницательность<\/small>/, character.profile.id);
    assert.match(summary, /<small>Расследование<\/small>/, character.profile.id);
  }
});

test("the lore section counts the lore sections of the character and offers the full lore", () => {
  for (const character of CHARACTERS) {
    const id = character.profile.id;
    const count = resolveLoreBiography(character.lore ?? {})?.sections?.length ?? 0;
    const summary = renderPart(character, "summary");
    if (count > 0) {
      assert.match(summary, new RegExp(`${count} (раздел|раздела|разделов)`), id);
      assert.match(summary, /data-action="open-lore-from-hero"/, id);
    } else {
      assert.match(summary, /пока пусто/, id);
    }
  }
});

test("Sara keeps the level controls in profile editing mode", () => {
  const editing = renderPart(sara, "summary", { editing: true });
  assert.match(editing, /stats five stats--editing/);
  assert.match(editing, /data-action="level-adjust"/);
  const normal = renderPart(sara, "summary");
  assert.doesNotMatch(normal, /data-action="level-adjust"/);
});

test("hero sections css: cards, picker, path and two columns on desktop", () => {
  assert.match(css, /\.hero-sec \{[^}]*border-radius: 14px;/);
  assert.match(css, /\.hero-sec__head \{[^}]*min-height: 44px;/);
  assert.match(css, /\.hero-sec\[open\] \.hero-sec__pre \{[^}]*display: none;/);
  assert.match(css, /\.hero-picker__item \{[^}]*min-height: 44px;/);
  assert.match(css, /\.hero-bar i \{[^}]*height: 100%;/);
  assert.match(css, /@media \(min-width: 1100px\) and \(min-height: 501px\) \{[\s\S]*?\.tab-panel\.is-active\[data-panel="profile"\] \{[^}]*grid-template-columns: 360px minmax\(0, 1fr\);/);
  assert.match(css, /#profilePanel \.main\.profile-part-summary \{[^}]*display: contents;/);
  assert.match(css, /#profilePanel \.main > \.hero-sections \{[^}]*grid-column: 2;/);
  assert.match(css, /#profilePanel \.main > \.banner \{[^}]*grid-row: 3;/);
});

test("app wiring: hero actions are bound and a pin change re-renders the profile panels", () => {
  assert.match(appSource, /import \{ bindHeroActions \} from "\.\/hero-actions\.js";/);
  assert.match(appSource, /bindHeroActions\(\);/);
  assert.match(appSource, /addEventListener\?\.\("sara:hero-pins-changed", \(\) => \{[\s\S]*?renderProfilePanels\(state, getDerivedStats\(state\)\);[\s\S]*?bindUi\(document\);/);
});

test("hero section icons css: line icon size and stroke, no emoji font size", () => {
  assert.match(css, /\.hero-sec__ic svg\.i \{[^}]*width: 22px;[^}]*stroke: currentColor;/);
  assert.doesNotMatch(css, /\.hero-sec__ic \{[^}]*font-size: 22px;/);
});
