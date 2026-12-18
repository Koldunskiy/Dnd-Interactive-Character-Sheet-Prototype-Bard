import test from "node:test";
import assert from "node:assert/strict";

import { character as aurelia } from "../../data/character.js";
import { sara } from "../../data/sara.js";
import { edvin } from "../../data/edvin.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import { renderProfile, resetProfileEditing } from "../../scripts/render/render-profile.js";
import { setSaraUxV12 } from "../../scripts/render/shared/sara-ux-flag.js";

function renderMarkup(character, { characterId = character.profile.id, flag = true } = {}) {
  setSaraUxV12(flag);
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  globalThis.document = {
    activeElement: null,
    querySelectorAll: () => [],
    querySelector: (selector) => selector === ".page" ? { dataset: { characterId } } : null,
  };
  globalThis.window = {
    matchMedia: () => ({ matches: true, addEventListener() {}, addListener() {} }),
  };
  try {
    resetProfileEditing(characterId);
    const state = structuredClone(character);
    state.profile.id = characterId;
    const root = { innerHTML: "" };
    renderProfile(root, state, getDerivedStats(state));
    return root.innerHTML;
  } finally {
    setSaraUxV12(false);
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
}

test("rolling hint and roll buttons appear together and only for characters with battleConsole", () => {
  for (const [character, expected] of [[sara, true], [aurelia, false], [edvin, false]]) {
    const markup = renderMarkup(character);
    const id = character.profile.id;
    assert.equal(markup.includes("нажми значение, чтобы бросить"), expected, `${id}: hint`);
    assert.equal(markup.includes("data-open-character-roll"), expected, `${id}: roll buttons`);
  }
});
