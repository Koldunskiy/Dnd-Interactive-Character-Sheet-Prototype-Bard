import test from "node:test";
import assert from "node:assert/strict";
import { sara } from "../../data/sara.js";
import { MONK_TECHNIQUES } from "../../data/monk-techniques.js";
import * as tech from "../../scripts/render/render-techniques.js";

function withPanelDom(panelId, render, state, fn) {
  const priorDocument = globalThis.document;
  const panel = {
    innerHTML: "",
    dataset: {},
    addEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    replaceChildren() {},
  };
  globalThis.document = {
    getElementById(id) { return id === panelId ? panel : null; },
    querySelector() { return null; },
  };
  try {
    render(state);
    return fn(panel);
  } finally {
    if (priorDocument === undefined) delete globalThis.document;
    else globalThis.document = priorDocument;
  }
}

function withTechniquesDom(state, fn) {
  return withPanelDom("techniquesPanel", tech.renderTechniquesPanel, state, fn);
}

function withBookDom(state, fn) {
  return withPanelDom("techniqueBookPanel", tech.renderTechniqueBookPanel, state, fn);
}

test("S6.1: the Techniques tab has the Sara technique HUD and spell-style cards", () => {
  withTechniquesDom(structuredClone(sara), (panel) => {
    assert.match(panel.innerHTML, /<div class="hud sara-technique-hud">/);
    assert.match(panel.innerHTML, /<h2>Техники<\/h2>/);
    assert.equal((panel.innerHTML.match(/<span class="chip/g) ?? []).length >= 3, true);
    assert.match(panel.innerHTML, /СЛ техник 19/);
    assert.match(panel.innerHTML, /с Поясом/);
    assert.doesNotMatch(panel.innerHTML, /<nav class="modes sara-subtabs"|Шпаргалка|Справочник|Подготовка/);
    assert.equal((panel.innerHTML.match(/<article class="tx-card is-selected"/g) ?? []).length, 10);
    assert.equal((panel.innerHTML.match(/<h3 class="tx-card__title">/g) ?? []).length, 10);
    assert.equal((panel.innerHTML.match(/<div class="tx-card__badges">/g) ?? []).length, 10);
    assert.equal((panel.innerHTML.match(/<p class="tx-card__summary">/g) ?? []).length, 10);
    assert.equal((panel.innerHTML.match(/<h2>/g) ?? []).length >= 6, true);
    assert.doesNotMatch(panel.innerHTML, /Источник:|Оригинал и источник|пульт/);
  });
});

test("S6.2: the Book has the HUD, search, level counters and the whole catalog", () => {
  withBookDom(structuredClone(sara), (panel) => {
    assert.match(panel.innerHTML, /<div class="hud sara-technique-hud">/);
    assert.match(panel.innerHTML, /<h2>Книга техник<\/h2>/);
    assert.match(panel.innerHTML, /<input type="search" data-technique-view="searchQuery"[^>]*placeholder="Поиск по названию или описанию"[^>]*aria-label="Поиск техник">/);
    assert.doesNotMatch(panel.innerHTML, /<label[^>]*>Поиск/);
    assert.match(panel.innerHTML, new RegExp(`Все ${MONK_TECHNIQUES.length}`));
    assert.match(panel.innerHTML, /До 13 ур\. \(/);
    assert.match(panel.innerHTML, /С 18 ур\. \(/);
    assert.match(panel.innerHTML, /<details class="fold technique-card__status">/);
    assert.equal((panel.innerHTML.match(/data-technique-card/g) ?? []).length, MONK_TECHNIQUES.length);
  });
});

test("S6.3: the Book has the level banner and the count box", () => {
  const state = structuredClone(sara);
  state.profile.level = 13;
  state.monk.processedLevel = 12;
  state.monk.replacementEntitlements = [];
  withBookDom(state, (panel) => {
    assert.match(panel.innerHTML, /<div class="tbanner sara-status" role="status">/);
    assert.match(panel.innerHTML, /<div class="cntbox">/);
    assert.match(panel.innerHTML, /Новые техники 13 уровня:/);
  });
});
