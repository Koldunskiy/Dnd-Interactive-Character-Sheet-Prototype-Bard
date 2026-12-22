import test from "node:test";
import assert from "node:assert/strict";
import { character as aurelia } from "../../data/character.js";
import { edvin } from "../../data/edvin.js";
import { sara } from "../../data/sara.js";
import { renderSaraLoreMarkup, resolveLoreBiography } from "../../scripts/render/render-lore.js";

for (const [label, character] of [["Aurelia", aurelia], ["Edvin", edvin]]) {
  test(`${label}: lore sections are built from filled fields only`, () => {
    const biography = resolveLoreBiography(character.lore);
    assert.ok(biography && biography.sections.length > 0);
    for (const section of biography.sections) {
      assert.ok(section.text.trim() !== "" && section.text.trim() !== "—", section.title);
    }
    const markup = renderSaraLoreMarkup(biography, "", 0).markup;
    assert.match(markup, /data-default-open="true" open><summary>Биография/);
    assert.doesNotMatch(markup, /О биографии/);
    for (const section of biography.sections) {
      assert.ok(markup.includes(section.title), `${label}: ${section.title}`);
    }
  });
}

test("Edvin lore shows bond and flaw with their text", () => {
  const biography = resolveLoreBiography(edvin.lore);
  const titles = biography.sections.map((section) => section.title);
  assert.ok(titles.includes("Привязанность") && titles.includes("Слабость"));
  const bond = biography.sections.find((section) => section.title === "Привязанность");
  assert.equal(bond.text, edvin.lore.bond.trim());
});

test("Sara lore keeps her own biography object untouched", () => {
  assert.equal(resolveLoreBiography(sara.lore), sara.lore.biography);
});
