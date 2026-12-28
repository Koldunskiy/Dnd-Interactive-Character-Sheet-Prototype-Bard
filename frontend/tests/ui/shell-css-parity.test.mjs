import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { character as aurelia } from "../../data/character.js";
import { sara } from "../../data/sara.js";
import { edvin } from "../../data/edvin.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import { renderProfile, resetProfileEditing } from "../../scripts/render/render-profile.js";
import { setSaraUxV12 } from "../../scripts/render/shared/sara-ux-flag.js";
import { collectNestedRuleBlocks } from "../helpers/css-blocks.mjs";

const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

function renderShellProfile(character, characterId) {
  setSaraUxV12(true);
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  globalThis.document = {
    activeElement: null,
    querySelectorAll: () => [],
    querySelector: (selector) => selector === ".page"
      ? { dataset: { characterId } }
      : null,
  };
  globalThis.window = {
    matchMedia: () => ({ matches: true, addEventListener() {}, addListener() {} }),
  };
  try {
    resetProfileEditing(characterId);
    const root = { innerHTML: "" };
    renderProfile(root, structuredClone(character), getDerivedStats(character));
    return root.innerHTML;
  } finally {
    setSaraUxV12(false);
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
}

const markups = {
  "sara-velaris": renderShellProfile(sara, "sara-velaris"),
  aurelia: renderShellProfile(aurelia, "aurelia"),
  "edvin-kholt": renderShellProfile(edvin, "edvin-kholt"),
};

test("passives use Sara's component for every shell character", () => {
  for (const [characterId, markup] of Object.entries(markups)) {
    assert.match(markup, /<div class="profile-passives-heading">Пассивные чувства<\/div>/, characterId);
    assert.match(markup, /<div class="stats three"(?:\s[^>]*)?>/, characterId);
    const statsMatch = markup.match(/<div class="stats three"(?:\s[^>]*)?>([\s\S]*?)<\/div>\s*<\/div>/);
    assert.ok(statsMatch, characterId);
    const statsMarkup = statsMatch[1];
    const passiveLabels = [...statsMarkup.matchAll(/<small>([^<]+)<\/small><b>/g)]
      .map((match) => match[1]);
    assert.deepEqual(passiveLabels, ["Восприятие", "Проницательность", "Расследование"], characterId);
    for (const label of ["Восприятие", "Проницательность", "Расследование"]) {
      assert.match(markup, new RegExp(`<small>${label}</small><b>`), `${characterId}: ${label}`);
    }
  }
});

test("scoped passives heading rule reaches only Aurelia and Edvin markup", () => {
  assert.doesNotMatch(markups["sara-velaris"], /aurelia-profile-shell/);
  for (const characterId of ["aurelia", "edvin-kholt"]) {
    const markup = markups[characterId];
    const heading = markup.indexOf('<div class="profile-passives-heading">');
    assert.ok(heading > 0, characterId);
    const shellStart = markup.indexOf('<div class="main aurelia-profile-shell">');
    assert.ok(shellStart >= 0 && heading > shellStart,
      `${characterId}: heading is outside .aurelia-profile-shell`);
  }
});

test("CSS scoped to Aurelia or Edvin never restyles stat tiles or their sizes", () => {
  const sizeProps = /(^|;)\s*(width|max-width|padding[\w-]*|gap|font-size|grid-template-columns)\s*:/;
  const files = fs.readdirSync("styles").filter((name) => /^sara-ux-.*\.css$/.test(name));
  assert.ok(files.length > 0);
  for (const name of files) {
    const css = stripComments(fs.readFileSync(path.join("styles", name), "utf8"));
    for (const { prelude, body } of collectNestedRuleBlocks(css)) {
      if (prelude.startsWith("@")) continue;
      for (const selector of prelude.split(",").map((value) => value.trim())) {
        const scoped = selector.includes("aurelia-profile-shell") ||
          /data-character-id="(?:aurelia|edvin-kholt)"/.test(selector);
        if (!scoped) continue;
        if (selector.includes(".profile-passives-heading")) continue;
        assert.doesNotMatch(selector, /\.stats|\.hero-stat-card|\.stat\b|\.profile-passives-heading/, `${name}: ${selector}`);
        if (/\.aurelia-profile-shell$/.test(selector)) {
          assert.doesNotMatch(body, sizeProps, `${name}: ${selector} sets sizes`);
        }
      }
    }
  }
});
