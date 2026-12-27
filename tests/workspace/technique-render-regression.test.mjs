import test from "node:test";
import assert from "node:assert/strict";
import { sara } from "../../data/sara.js";
import { CLERIC_CANTRIPS, WARRIOR_ADEPT_STYLES } from "../../data/monk-techniques.js";
import { renderTechniqueBookPanel, renderTechniquesPanel } from "../../scripts/render/render-techniques.js";
import { activationLabel, fightingStylePresentation, spellTitle } from "../../scripts/presentation/ru.js";

test("technique tabs no longer render replaced battle forms", () => {
  const makePanel = () => ({ innerHTML: "", dataset: {}, addEventListener() {},
    querySelector() { return null; }, querySelectorAll() { return []; }, replaceChildren() {} });
  const mine = makePanel();
  const book = makePanel();
  const priorDocument = globalThis.document;
  globalThis.document = {
    getElementById(id) {
      if (id === "techniquesPanel") return mine;
      if (id === "techniqueBookPanel") return book;
      return null;
    },
  };
  try {
    const state = structuredClone(sara);
    renderTechniquesPanel(state);
    renderTechniqueBookPanel(state);
    assert.match(mine.innerHTML, /<h2>Техники<\/h2>/);
    assert.match(book.innerHTML, /<h2>Книга техник<\/h2>/);
    for (const panel of [mine, book]) {
      assert.doesNotMatch(panel.innerHTML, /data-technique-tab=/);
      assert.match(panel.innerHTML, /tx-badge tx-badge--act">Активация:/);
      assert.match(panel.innerHTML, /tx-badge">Стоимость:/);
      assert.doesNotMatch(panel.innerHTML, /data-technique-form=/);
    }
  } finally {
    if (priorDocument === undefined) delete globalThis.document;
    else globalThis.document = priorDocument;
  }
});

test("fighting styles and roll timing labels use Russian presentation text", () => {
  assert.equal(WARRIOR_ADEPT_STYLES.length, 7);
  assert.equal(activationLabel("after-roll"), "После броска");
  assert.equal(activationLabel("on-miss"), "При промахе");
  assert.equal(spellTitle("Hypnotic Pattern"), "Гипнотический узор");
  assert.equal(CLERIC_CANTRIPS.length, 9);
  for (const style of WARRIOR_ADEPT_STYLES) {
    assert.ok(fightingStylePresentation(style).title);
  }
});
