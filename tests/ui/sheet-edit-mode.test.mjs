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

const withEditFlag = (base, value, level = null) => {
  const copy = structuredClone(base);
  copy.ui = { ...(copy.ui ?? {}), abilitiesEditable: value };
  if (level != null) copy.profile.level = level;
  return copy;
};

const countMatches = (html, pattern) => (html.match(pattern) ?? []).length;

test("non-monk sheets use toggle-abilities-edit and follow the saved edit flag", () => {
  for (const base of [aurelia, edvin]) {
    const id = base.profile.id;
    const idle = renderSheet(withEditFlag(base, false));
    assert.match(idle, /data-action="toggle-abilities-edit"[^>]*>Править</, id);
    assert.doesNotMatch(idle, /data-action="toggle-profile-edit"/, id);
    assert.doesNotMatch(idle, /profile-edit-banner/, id);
    assert.doesNotMatch(idle, /data-action="level-adjust"/, id);

    const editing = renderSheet(withEditFlag(base, true));
    assert.match(editing, /data-action="toggle-abilities-edit"[^>]*>Готово</, id);
    assert.match(editing, /profile-edit-toggle gold/, id);
    assert.match(editing, /profile-edit-banner/, id);
  }
});

test("Sara keeps toggle-profile-edit and follows the session editing mode, not the saved flag", () => {
  const idle = renderSheet(withEditFlag(sara, true));
  assert.match(idle, /data-action="toggle-profile-edit"[^>]*>Править</);
  assert.doesNotMatch(idle, /toggle-abilities-edit/);
  assert.doesNotMatch(idle, /profile-edit-banner/);
  assert.doesNotMatch(idle, /data-action="level-adjust"/);

  const editing = renderSheet(withEditFlag(sara, true), { profileEditing: true });
  assert.match(editing, /data-action="toggle-profile-edit"[^>]*>Готово</);
  assert.match(editing, /profile-edit-banner/);
  assert.equal(countMatches(editing, /data-action="level-adjust"/g), 2);
});

test("level controls: two buttons for the bard while editing, none for the artificer, ends are disabled", () => {
  const bard = renderSheet(withEditFlag(aurelia, true));
  assert.equal(countMatches(bard, /data-action="level-adjust"/g), 2);
  assert.match(bard, /data-delta="-1"/);
  assert.match(bard, /data-delta="1"/);
  assert.match(bard, /Уровень 12/);
  assert.doesNotMatch(bard, /data-action="level-adjust" data-delta="-1"[^>]*disabled/);
  assert.doesNotMatch(bard, /data-action="level-adjust" data-delta="1"[^>]*disabled/);

  assert.doesNotMatch(renderSheet(withEditFlag(edvin, true)), /data-action="level-adjust"/);

  assert.match(renderSheet(withEditFlag(aurelia, true, 1)), /data-action="level-adjust" data-delta="-1"[^>]*disabled/);
  assert.match(renderSheet(withEditFlag(aurelia, true, 20)), /data-action="level-adjust" data-delta="1"[^>]*disabled/);
});

test("sheet level control css", () => {
  assert.match(css, /\.sheet-level-control \{[^}]*display: inline-flex;/);
  assert.match(css, /\.sheet-level-control \.level-inline-btn:disabled \{[^}]*opacity: 0\.4;/);
});
