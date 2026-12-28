import test from "node:test";
import assert from "node:assert/strict";

import { character as aurelia } from "../../data/character.js";
import { edvin } from "../../data/edvin.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";

test("Aurelia and Edvin sheet spell headings use the Sara tab heading marker", async () => {
  const { renderSpells } = await import("../../scripts/render/render-spells.js");
  const { renderSpellLibrary } = await import("../../scripts/render/render-spell-library.js");
  for (const character of [aurelia, edvin]) {
    const derived = getDerivedStats(character);
    const spellsRoot = { innerHTML: "" };
    renderSpells(spellsRoot, structuredClone(character), derived);
    assert.equal((spellsRoot.innerHTML.match(/sara-tab-heading/g) ?? []).length, 1);
    const libraryRoot = { innerHTML: "" };
    renderSpellLibrary(libraryRoot, structuredClone(character), derived);
    assert.equal((libraryRoot.innerHTML.match(/sara-tab-heading/g) ?? []).length, 1);
  }
});
