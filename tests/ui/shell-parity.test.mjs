import test from "node:test";
import assert from "node:assert/strict";
import { character as aurelia } from "../../data/character.js";
import { edvin } from "../../data/edvin.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import { renderProfile, resetProfileEditing } from "../../scripts/render/render-profile.js";
import { sara } from "../../data/sara.js";
import { renderInventoryMarkup } from "../../scripts/render/render-inventory.js";
import { resolveLoreBiography } from "../../scripts/render/render-lore.js";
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

const CHARACTERS = [["Sara", sara], ["Aurelia", aurelia], ["Edvin", edvin]];
const PROFILE_MARKERS = ['<h2>Подробнее</h2>', 'data-sara-key="profile-race"', 'data-sara-key="profile-background"', 'data-sara-key="profile-class-features"'];
const INVENTORY_MARKERS = ["sara-inventory-summary", "sara-inventory-wallet", "inventory-list", "sara-inventory-editors"];

test("profile detail folds share one structure across sheet characters", () => {
  for (const [label, character] of CHARACTERS) {
    const markup = renderProfileMarkup(character);
    for (const marker of PROFILE_MARKERS) assert.ok(markup.includes(marker), `${label}: ${marker}`);
  }
});

test("inventory markup shares the unified markers across sheet characters", () => {
  for (const [label, character] of CHARACTERS) {
    const markup = renderInventoryMarkup(structuredClone(character));
    for (const marker of INVENTORY_MARKERS) assert.ok(markup.includes(marker), `${label}: ${marker}`);
  }
});

test("lore is built from the same biography structure for sheet characters", () => {
  for (const [label, character] of CHARACTERS) {
    const biography = resolveLoreBiography(character.lore);
    assert.ok(biography && biography.sections.length > 0, label);
  }
});
