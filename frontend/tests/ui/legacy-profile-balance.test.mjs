import test from "node:test";
import assert from "node:assert/strict";

import { character as aurelia } from "../../data/character.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import { renderProfile, resetProfileEditing } from "../../scripts/render/render-profile.js";
import { setSaraUxV12 } from "../../scripts/render/shared/sara-ux-flag.js";

test("legacy Aurelia profile on an unregistered fixture id keeps balanced markup", () => {
  const fixture = structuredClone(aurelia);
  fixture.profile.id = "aurelia-legacy-fixture";
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  globalThis.document = {
    activeElement: null,
    querySelectorAll: () => [],
    querySelector: (selector) => selector === ".page"
      ? { dataset: { characterId: fixture.profile.id } }
      : null,
  };
  globalThis.window = {
    matchMedia: () => ({ matches: true, addEventListener() {}, addListener() {} }),
  };
  try {
    setSaraUxV12(false);
    resetProfileEditing(fixture.profile.id);
    const root = { innerHTML: "" };
    renderProfile(root, fixture, getDerivedStats(fixture));
    const markup = root.innerHTML;
    assert.equal((markup.match(/<div\b/g) ?? []).length, (markup.match(/<\/div>/g) ?? []).length);
    assert.match(markup, /class="profile-ability-grid"/);
    assert.doesNotMatch(markup, /aurelia-profile-shell|Пассивные чувства/);
  } finally {
    setSaraUxV12(false);
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});
