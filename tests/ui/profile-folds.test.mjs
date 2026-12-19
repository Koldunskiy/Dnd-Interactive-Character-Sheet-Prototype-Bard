import test from "node:test";
import assert from "node:assert/strict";
import { character as aurelia } from "../../data/character.js";
import { edvin } from "../../data/edvin.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import { renderProfile, resetProfileEditing } from "../../scripts/render/render-profile.js";
import { isSaraUxV12, setSaraUxV12 } from "../../scripts/render/shared/sara-ux-flag.js";

function renderProfileMarkup(character) {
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
    renderProfile(root, structuredClone(character), getDerivedStats(character));
    return root.innerHTML;
  } finally {
    setSaraUxV12(previousV12);
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
}

for (const [label, character, backgroundMarker] of [
  ["Aurelia", aurelia, "По многочисленным просьбам"],
  ["Edvin", edvin, "Член гильдии ремесленников."],
]) {
  test(`${label}: profile details use the unified folds`, () => {
    const markup = renderProfileMarkup(character);
    assert.ok(markup.includes("<h2>Подробнее</h2>"));
    for (const key of ["profile-race", "profile-background", "profile-class-features"]) {
      assert.ok(markup.includes(`data-sara-key="${key}"`), key);
    }
    assert.ok(markup.includes(backgroundMarker), backgroundMarker);
    const disclosures = markup.match(/<details[^>]*data-profile-disclosure="class-feature-\d+"[^>]*>/g) ?? [];
    assert.ok(disclosures.length > 0);
    assert.equal(disclosures.some((tag) => /\sopen(\s|>|=)/.test(tag)), false);
  });
}
