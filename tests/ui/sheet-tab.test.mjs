import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { character as aurelia } from "../../data/character.js";
import { sara } from "../../data/sara.js";
import { edvin } from "../../data/edvin.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import {
  CHARACTER_DESCRIPTORS,
  TAB_CATALOG,
  validateDescriptor,
} from "../../scripts/characters.js";
import { renderProfile, resetProfileEditing } from "../../scripts/render/render-profile.js";
import {
  isSaraUxV12,
  setSaraUxV12,
} from "../../scripts/render/shared/sara-ux-flag.js";

const html = fs.readFileSync("index.html", "utf8");
const appSource = fs.readFileSync("scripts/app.js", "utf8");
const CHARACTERS = [
  ["aurelia", aurelia],
  ["sara-velaris", sara],
  ["edvin-kholt", edvin],
];

function renderPart(character, part) {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const previousV12 = isSaraUxV12();
  setSaraUxV12(true);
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
  try {
    resetProfileEditing(character.profile.id);
    const root = { innerHTML: "" };
    const options = part ? { part } : undefined;
    renderProfile(root, structuredClone(character), getDerivedStats(character), options);
    return root.innerHTML;
  } finally {
    setSaraUxV12(previousV12);
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
}

test("sheet tab is registered right after profile for every character", () => {
  assert.ok(TAB_CATALOG.includes("sheet"));
  assert.equal(TAB_CATALOG.indexOf("sheet"), TAB_CATALOG.indexOf("profile") + 1);
  for (const [id, descriptor] of Object.entries(CHARACTER_DESCRIPTORS)) {
    assert.equal(descriptor.tabs[0], "profile", id);
    assert.equal(descriptor.tabs[1], "sheet", id);
    assert.deepEqual(validateDescriptor(descriptor), [], id);
  }
});

test("index.html has the sheet tab button and the sheetPanel container", () => {
  const nav = html.match(/<nav class="tabs card"[\s\S]*?<\/nav>/)?.at(0) ?? "";
  const order = [...nav.matchAll(/data-tab="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(order[0], "profile");
  assert.equal(order[1], "sheet");
  assert.match(nav, /data-tab="sheet"[\s\S]*?aria-label="Лист"[\s\S]*?<span class="tab-btn__label">Лист<\/span>/);
  assert.match(html, /<article class="tab-panel card section" data-panel="sheet">\s*<header class="chapter"><h2>Лист персонажа<\/h2><\/header>\s*<div id="sheetPanel"><\/div>\s*<\/article>/);
  const panels = [...html.matchAll(/data-panel="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(panels.indexOf("sheet"), panels.indexOf("profile") + 1);
});

test("sheet-tab stylesheet is linked before the V12 layer and the last link is unchanged", () => {
  const links = [...html.matchAll(/<link rel="stylesheet" href="\.\/styles\/([^"]+)">/g)].map((match) => match[1]);
  assert.ok(links.includes("sara-ux-sheet-tab.css"));
  assert.ok(links.indexOf("sara-ux-sheet-tab.css") < links.indexOf("sara-ux-v12.css"));
  assert.equal(links.at(-1), "sara-ux-responsive.css");
  assert.ok(fs.existsSync("styles/sara-ux-sheet-tab.css"));
});

for (const [id, character] of CHARACTERS) {
  const editAction = id === "sara-velaris" ? "toggle-profile-edit" : "toggle-abilities-edit";
  test(`${id}: part "summary" keeps heroes stats and drops the sheet sections`, () => {
    const summary = renderPart(character, "summary");
    assert.match(summary, /profile-passives-heading|profile-hero-stats|stats five/);
    assert.match(summary, /profile-part-summary/);
    assert.doesNotMatch(summary, /data-sara-key="profile-abilities"/);
    assert.doesNotMatch(summary, /data-sara-key="profile-skills"/);
    const checks = [...summary.matchAll(/data-open-character-roll data-roll-kind="ability-check" data-roll-id="([^"]+)"/g)];
    assert.deepEqual(checks.map((match) => match[1]), [
      "strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma",
    ]);
    assert.equal((summary.match(/data-open-character-roll/g) ?? []).length, checks.length);
    assert.doesNotMatch(summary, /data-action="toggle-profile-edit"/);
  });

  test(`${id}: part "sheet" has abilities, skills, details, rolls and the edit toggle`, () => {
    const sheet = renderPart(character, "sheet");
    assert.match(sheet, /data-sara-key="sheet-heading"/);
    assert.match(sheet, /data-sara-key="sheet-abilities"/);
    assert.doesNotMatch(sheet, /data-sara-key="profile-abilities"/);
    assert.doesNotMatch(sheet, /data-sara-key="profile-skills"/);
    assert.match(sheet, /data-open-character-roll/);
    assert.match(sheet, new RegExp(`data-action="${editAction}"`));
    assert.match(sheet, /<h2>Подробнее<\/h2>/);
    assert.doesNotMatch(sheet, /profile-passives-heading/);
    assert.doesNotMatch(sheet, /data-sara-key="profile-heading"/);
  });

  test(`${id}: default call still renders the whole profile as before`, () => {
    const all = renderPart(character, undefined);
    assert.match(all, /data-sara-key="profile-heading"/);
    assert.match(all, /data-sara-key="profile-abilities"/);
    assert.match(all, /data-sara-key="profile-skills"/);
    assert.match(all, new RegExp(`data-action="${editAction}"`));
    assert.doesNotMatch(all, /profile-part-summary/);
    assert.doesNotMatch(all, /data-sara-key="sheet-heading"/);
  });
}

test("app wiring: roll and skill-search handlers are bound for both profile and sheet panels", () => {
  assert.match(appSource, /bindProfileRoot\(document\.getElementById\("profilePanel"\)\)/);
  assert.match(appSource, /bindProfileRoot\(document\.getElementById\("sheetPanel"\)\)/);
  assert.match(appSource, /renderProfile\(document\.getElementById\("sheetPanel"\), state, derived, \{ part: "sheet" \}\)/);
  assert.match(appSource, /action === "toggle-profile-edit"[\s\S]*?renderProfilePanels\(/);
});
