import test from "node:test";
import assert from "node:assert/strict";
import { sara } from "../../data/sara.js";
import { MONK_TECHNIQUES } from "../../data/monk-techniques.js";
import * as tech from "../../scripts/render/render-techniques.js";

function render(panelId, render, state) {
  const priorDocument = globalThis.document;
  const panel = {
    innerHTML: "", dataset: {}, addEventListener() {}, replaceChildren() {},
    querySelector() { return null; }, querySelectorAll() { return []; },
  };
  globalThis.document = {
    getElementById(id) { return id === panelId ? panel : null; },
    querySelector() { return null; },
  };
  try {
    render(state);
    return panel.innerHTML;
  } finally {
    if (priorDocument === undefined) delete globalThis.document;
    else globalThis.document = priorDocument;
  }
}

test("S6.1: the Techniques tab has Sara HUD and spell-style cards", () => {
  const markup = render("techniquesPanel", tech.renderTechniquesPanel, structuredClone(sara));
  assert.match(markup, /<div class="hud sara-technique-hud">/);
  assert.match(markup, /<h2>Техники<\/h2>/);
  assert.match(markup, /СЛ техник 19/);
  assert.doesNotMatch(markup, /Шпаргалка|Справочник|Подготовка|<nav class="modes sara-subtabs"/);
  assert.equal((markup.match(/<article class="tx-card is-selected"/g) ?? []).length, 10);
  assert.equal((markup.match(/<h3 class="tx-card__title">/g) ?? []).length, 10);
});

test("S6.2: the Book has search, chips and the whole catalog", () => {
  const markup = render("techniqueBookPanel", tech.renderTechniqueBookPanel, structuredClone(sara));
  assert.match(markup, /<h2>Книга техник<\/h2>/);
  assert.match(markup, /placeholder="Поиск по названию или описанию"/);
  assert.match(markup, new RegExp(`Все ${MONK_TECHNIQUES.length}`));
  assert.match(markup, /До 13 ур\. \(/);
  assert.match(markup, /С 18 ур\. \(/);
  assert.equal((markup.match(/data-technique-card/g) ?? []).length, MONK_TECHNIQUES.length);
});
