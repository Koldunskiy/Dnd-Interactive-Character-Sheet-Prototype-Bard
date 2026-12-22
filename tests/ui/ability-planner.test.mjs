import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { character as aurelia } from "../../data/character.js";
import { sara } from "../../data/sara.js";
import { edvin } from "../../data/edvin.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import { renderProfile, resetProfileEditing, toggleProfileEditing } from "../../scripts/render/render-profile.js";
import { isSaraUxV12, setSaraUxV12 } from "../../scripts/render/shared/sara-ux-flag.js";

const css = fs.readFileSync("styles/sara-ux-sheet-tab.css", "utf8");

function renderSheet(character, { profileEditing = false } = {}) {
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
    if (profileEditing) toggleProfileEditing(character.profile.id);
    const root = { innerHTML: "" };
    renderProfile(root, structuredClone(character), getDerivedStats(character), { part: "sheet" });
    return root.innerHTML;
  } finally {
    resetProfileEditing(character.profile.id);
    setSaraUxV12(previousV12);
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
}

const withFlag = (base, value) => {
  const copy = structuredClone(base);
  copy.ui = { ...(copy.ui ?? {}), abilitiesEditable: value };
  return copy;
};
const count = (html, pattern) => (html.match(pattern) ?? []).length;

test("the planner is hidden outside edit mode", () => {
  for (const base of [aurelia, edvin]) {
    assert.doesNotMatch(renderSheet(withFlag(base, false)), /data-sara-key="ability-planner"/, base.profile.id);
  }
  assert.doesNotMatch(renderSheet(withFlag(sara, true)), /data-sara-key="ability-planner"/);
});

test("the planner shows six rows, twelve adjust buttons and one reset button in edit mode", () => {
  const cases = [
    renderSheet(withFlag(aurelia, true)),
    renderSheet(withFlag(edvin, true)),
    renderSheet(withFlag(sara, true), { profileEditing: true }),
  ];
  for (const html of cases) {
    const planner = html.match(/<section class="panel-section ability-planner"[\s\S]*?<\/section>/)?.[0] ?? "";
    assert.ok(planner);
    assert.equal(count(planner, /data-ability-planner="/g), 6);
    assert.equal(count(planner, /data-action="ability-adjust"/g), 12);
    assert.equal(count(planner, /data-action="abilities-reset"/g), 1);
  }
});

test("the planner counter matches the hero data", () => {
  const edvinHtml = renderSheet(withFlag(edvin, true));
  assert.match(edvinHtml, /Потрачено 33 из 33 очков · Осталось 0/);
  assert.doesNotMatch(edvinHtml, /ability-planner__budget--over/);

  const saraHtml = renderSheet(withFlag(sara, true), { profileEditing: true });
  assert.match(saraHtml, /Потрачено 37 из 33 очков · Превышение на 4/);
  assert.match(saraHtml, /ability-planner__budget--over/);

  assert.match(renderSheet(withFlag(aurelia, true)), /Потрачено \d+ из 33 очков/);
});

test("planner buttons are disabled on the score limits", () => {
  const low = withFlag(aurelia, true);
  low.abilities.strength = 8;
  assert.match(renderSheet(low), /data-ability-id="strength" data-delta="-1"[^>]*disabled/);
  const high = withFlag(aurelia, true);
  high.abilities.strength = 30;
  assert.match(renderSheet(high), /data-ability-id="strength" data-delta="1"[^>]*disabled/);
});

test("planner css", () => {
  assert.match(css, /\.ability-planner__budget--over \{[^}]*color:/);
  assert.match(css, /\.ability-planner__row \{[^}]*display: grid;/);
});
