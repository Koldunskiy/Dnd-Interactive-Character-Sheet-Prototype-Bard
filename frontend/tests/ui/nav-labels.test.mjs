import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { CHARACTER_DESCRIPTORS, hasCapability } from "../../scripts/characters.js";
import { applyShellSidebarPresentation } from "../../scripts/render/shared/shell-presentation.js";
import { findBlocks } from "../helpers/css-blocks.mjs";

const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

const html = fs.readFileSync("index.html", "utf8");
const nav = (html.match(/<nav class="tabs card"[\s\S]*?<\/nav>/)?.at(0)) ?? "";
const staticLabels = new Map();
const ariaLabels = new Map();
for (const button of nav.match(/<button\b[\s\S]*?<\/button>/g) ?? []) {
  const tab = button.match(/data-tab="([^"]+)"/)?.at(1);
  const label = button.match(/<span class="tab-btn__label">([^<]+)<\/span>/)?.at(1);
  const aria = button.match(/aria-label="([^"]+)"/)?.at(1);
  if (tab && label) {
    staticLabels.set(tab, label.trim());
    ariaLabels.set(tab, aria ?? "");
  }
}

const EXPECTED_STATIC = {
  profile: "Герой",
  sheet: "Лист",
  techniques: "Техники",
  spells: "Магия",
  inventory: "Вещи",
  lore: "Лор",
  "spell-library": "Книга",
  "technique-book": "Книга",
  infusions: "Инфузии",
};

function shellMeleeLabel(isBattleConsole) {
  const label = { textContent: "" };
  const actionsTab = {
    querySelector: () => label,
    setAttribute() {},
    hasAttribute: () => false,
  };
  applyShellSidebarPresentation({ actionsTab, isBattleConsole });
  return label.textContent;
}

function visibleLabels(characterId) {
  return CHARACTER_DESCRIPTORS[characterId].tabs.map((tab) => tab === "melee"
    ? shellMeleeLabel(hasCapability(characterId, "battleConsole"))
    : staticLabels.get(tab));
}

test("every registered tab has a visible label in index.html", () => {
  assert.ok(staticLabels.size >= 8);
  for (const [characterId, descriptor] of Object.entries(CHARACTER_DESCRIPTORS)) {
    for (const tab of descriptor.tabs) {
      assert.ok(staticLabels.get(tab), `${characterId}: no visible label for ${tab}`);
    }
  }
});

test("visible labels match index.html and the shell presentation, independent of tab order", () => {
  assert.equal(shellMeleeLabel(true), "Действия");
  assert.equal(shellMeleeLabel(false), "Бой");
  assert.equal(staticLabels.get("melee"), "Бой");
  for (const [tab, expected] of Object.entries(EXPECTED_STATIC)) {
    assert.equal(staticLabels.get(tab), expected, tab);
  }
  const counts = {};
  for (const [characterId, descriptor] of Object.entries(CHARACTER_DESCRIPTORS)) {
    counts[characterId] = descriptor.tabs.length;
  }
  assert.deepEqual(counts, { aurelia: 7, "sara-velaris": 7, "edvin-kholt": 8 });
  assert.ok(visibleLabels("sara-velaris").includes("Действия"));
  assert.ok(visibleLabels("aurelia").includes("Действия"));
  assert.ok(visibleLabels("edvin-kholt").includes("Действия"));
  assert.ok(visibleLabels("edvin-kholt").includes("Инфузии"));
});

test("Aurelia and Edvin labels are not longer than Sara longest label", () => {
  const saraMax = Math.max(...visibleLabels("sara-velaris").map((label) => label.length));
  assert.equal(saraMax, 8);
  for (const characterId of ["aurelia", "edvin-kholt"]) {
    const longest = Math.max(...visibleLabels(characterId).map((label) => label.length));
    assert.ok(longest <= saraMax, `${characterId}: ${longest} > ${saraMax}`);
  }
});

test("long spell tab titles stay in aria-label only", () => {
  assert.equal(staticLabels.get("spells"), "Магия");
  assert.equal(ariaLabels.get("spells"), "Заклинания");
  assert.equal(staticLabels.get("spell-library"), "Книга");
  assert.equal(ariaLabels.get("spell-library"), "Библиотека заклинаний");
  assert.equal(staticLabels.get("technique-book"), "Книга");
  assert.equal(ariaLabels.get("technique-book"), "Книга техник");
});

test("navigation CSS keeps equal columns by tab count and clips instead of scrolling", () => {
  const css = fs.readFileSync("styles/sara-ux-bridge.css", "utf8");
  const blocks = findBlocks(stripComments(css), [".content > nav.tabs"], "body.sara-ux.sara-ux.sara-ux");
  assert.equal(blocks.length, 1);
  const [block] = blocks;
  assert.match(block.body,
    /grid-template-columns:\s*repeat\(\s*var\(--tab-count,\s*5\)\s*,\s*minmax\(0,\s*1fr\)\s*\)/);
  assert.match(block.body, /overflow:\s*hidden/);
});

test("source guard: nav.tabs is excluded from tab swipe gestures", () => {
  const source = fs.readFileSync("scripts/tabs.js", "utf8");
  assert.match(source, /EXCLUDED_GESTURE_TARGETS = \[[\s\S]*?"nav\.tabs"/);
});
