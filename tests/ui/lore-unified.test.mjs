import test from "node:test";
import assert from "node:assert/strict";

import { character as aurelia } from "../../data/character.js";
import { edvin } from "../../data/edvin.js";
import { resolveLoreBiography, renderSaraLoreMarkup } from "../../scripts/render/render-lore.js";

test("sheet lore biographies are unified through the lore adapter", () => {
  const aureliaBiography = resolveLoreBiography(aurelia.lore);
  const edvinBiography = resolveLoreBiography(edvin.lore);
  assert.ok(aureliaBiography.sections.length > 0);
  assert.equal(aureliaBiography.sections.some((section) => section.text === "—"), false);
  assert.ok(edvinBiography.sections.some((section) => section.title === "Привязанность"));
  assert.ok(edvinBiography.sections.some((section) => section.title === "Слабость"));
  assert.ok(renderSaraLoreMarkup(edvinBiography).markup.includes("sara-lore"));
});
