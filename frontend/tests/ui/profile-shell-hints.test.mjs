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
  for (const [character, expected] of [[sara, true], [aurelia, true], [edvin, true]]) {
    const markup = renderMarkup(character);
    const id = character.profile.id;
    assert.equal(markup.includes("нажми значение, чтобы бросить"), expected, `${id}: hint`);
    assert.equal(markup.includes("data-open-character-roll"), expected, `${id}: roll buttons`);
  }
});

const disclosureKeys = (markup) =>
  [...markup.matchAll(/data-profile-disclosure="([^"]+)"/g)].map((match) => match.at(1));
const count = (markup, text) => markup.split(text).length - 1;

test("shell profile disclosure keys are unique", () => {
  for (const character of [sara, aurelia, edvin]) {
    const keys = disclosureKeys(renderMarkup(character));
    assert.equal(new Set(keys).size, keys.length, `${character.profile.id}: ${keys.join(", ")}`);
  }
});

test("Aurelia and Edvin shell profile has no summary", () => {
  const aureliaMarkup = renderMarkup(aurelia);
  assert.equal(count(aureliaMarkup, "Описание персонажа"), 0);
  assert.equal(count(aureliaMarkup, "Сводка персонажа"), 0);
  assert.equal(count(aureliaMarkup, 'data-profile-disclosure="hero-summary"'), 0);
  const edvinMarkup = renderMarkup(edvin);
  assert.equal(count(edvinMarkup, "Описание персонажа"), 0);
  assert.equal(count(edvinMarkup, "Сводка персонажа"), 0);
  assert.equal(count(edvinMarkup, 'data-profile-disclosure="hero-summary"'), 0);
});

test("legacy Aurelia fixture keeps its description block", () => {
  const markup = renderMarkup(aurelia, { characterId: "aurelia-legacy-fixture", flag: false });
  assert.equal(count(markup, "Описание персонажа"), 1);
  assert.equal(count(markup, "Сводка персонажа"), 0);
  assert.equal(count(markup, 'data-profile-disclosure="hero-summary"'), 1);
});
