import test from "node:test";
import assert from "node:assert/strict";

import { character as aurelia } from "../../data/character.js";
import { sara } from "../../data/sara.js";
import { edvin } from "../../data/edvin.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import { renderProfile, resetProfileEditing } from "../../scripts/render/render-profile.js";
import { isSaraUxV12, setSaraUxV12 } from "../../scripts/render/shared/sara-ux-flag.js";

const FOLDS = ["sara-fold-race", "sara-fold-background", "sara-fold-class-features"];
const CARDS = ["class-feature-0", "race-trait-0"];

function fakeNode(key) {
  return {
    dataset: { profileDisclosure: key },
    open: false,
    listeners: {},
    addEventListener(type, handler) { this.listeners[type] = handler; },
  };
}

const makeNodes = () => [...FOLDS, ...CARDS].map(fakeNode);
const byKey = (nodes, key) => nodes.find((node) => node.dataset.profileDisclosure === key);

function renderWithNodes(character, nodes, afterRender = null) {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const previousV12 = isSaraUxV12();
  setSaraUxV12(true);
  globalThis.document = {
    activeElement: null,
    querySelectorAll: (selector) => selector === "#sheetPanel details[data-profile-disclosure]" ? nodes : [],
    querySelector: (selector) => selector === ".page"
      ? { dataset: { characterId: character.profile.id } }
      : null,
  };
  globalThis.window = {
    matchMedia: () => ({ matches: true, addEventListener() {}, addListener() {} }),
  };
  try {
    resetProfileEditing(character.profile.id);
    renderProfile({ innerHTML: "" }, structuredClone(character), getDerivedStats(character), { part: "sheet" });
    if (afterRender) afterRender();
  } finally {
    resetProfileEditing(character.profile.id);
    setSaraUxV12(previousV12);
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
}

test("the sheet sections of the bard and the artificer open by default and the feature cards stay closed", () => {
  for (const character of [aurelia, edvin]) {
    const nodes = makeNodes();
    renderWithNodes(character, nodes);
    for (const key of FOLDS) assert.equal(byKey(nodes, key).open, true, `${character.profile.id} ${key}`);
    for (const key of CARDS) assert.equal(byKey(nodes, key).open, false, `${character.profile.id} ${key}`);
  }
});

test("Sara sections open by default and a section closed by the user stays closed", () => {
  const first = makeNodes();
  renderWithNodes(sara, first, () => {
    for (const key of FOLDS) assert.equal(byKey(first, key).open, true, key);
    for (const key of CARDS) assert.equal(byKey(first, key).open, false, key);
    const closed = byKey(first, "sara-fold-class-features");
    closed.open = false;
    assert.equal(typeof closed.listeners.toggle, "function");
    closed.listeners.toggle();
  });

  const second = makeNodes();
  renderWithNodes(sara, second);
  assert.equal(byKey(second, "sara-fold-class-features").open, false);
  assert.equal(byKey(second, "sara-fold-race").open, true);
  assert.equal(byKey(second, "sara-fold-background").open, true);
  for (const key of CARDS) assert.equal(byKey(second, key).open, false, key);
});
