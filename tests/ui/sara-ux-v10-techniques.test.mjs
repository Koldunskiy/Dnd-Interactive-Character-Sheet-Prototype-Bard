import test from "node:test";
import assert from "node:assert/strict";
import { sara } from "../../data/sara.js";
import { MONK_TECHNIQUES } from "../../data/monk-techniques.js";
import * as tech from "../../scripts/render/render-techniques.js";

function withTechniquesDom(state, fn) {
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
    getElementById(id) { return id === "techniquesPanel" ? panel : null; },
    querySelector() { return null; },
  };
  try {
    tech.renderTechniquesPanel(state);
    return fn(panel);
  } finally {
    if (priorDocument === undefined) delete globalThis.document;
    else globalThis.document = priorDocument;
  }
}

test("S6.1: mine mode has the Sara technique HUD and row markup", () => {
  withTechniquesDom(structuredClone(sara), (panel) => {
    assert.match(panel.innerHTML, /<div class="hud sara-technique-hud">/);
    assert.match(panel.innerHTML, /<h2>Техники<\/h2>/);
    assert.equal((panel.innerHTML.match(/<span class="chip/g) ?? []).length >= 3, true);
    assert.match(panel.innerHTML, /СЛ техник 19/);
    assert.match(panel.innerHTML, /с Поясом/);
    assert.match(panel.innerHTML, /<nav class="modes sara-subtabs"/);
    for (const label of ["Шпаргалка", "Справочник", "Подготовка"]) {
      assert.match(panel.innerHTML, new RegExp(label));
    }
    assert.match(panel.innerHTML, /class="sel"[^>]*data-technique-tab="mine"/);
    assert.equal((panel.innerHTML.match(/tcard mine/g) ?? []).length, 10);
    assert.equal((panel.innerHTML.match(/<span class="tt">/g) ?? []).length, 10);
    assert.equal((panel.innerHTML.match(/<span class="sub technique-card__meta">/g) ?? []).length, 10);
    assert.equal((panel.innerHTML.match(/<span class="sum technique-row__essence">/g) ?? []).length, 10);
    assert.equal((panel.innerHTML.match(/<h2>/g) ?? []).length >= 6, true);
    assert.doesNotMatch(panel.innerHTML, /Источник:|Оригинал и источник|пульт/);
  });
});

test("S6.2: catalog mode has search and level counters", () => {
  const state = structuredClone(sara);
  state.ui = state.ui ?? {};
  state.ui.techniques = { ...(state.ui.techniques ?? {}), mode: "catalog" };
  withTechniquesDom(state, (panel) => {
    assert.match(panel.innerHTML, /<input type="search" data-technique-view="searchQuery"[^>]*placeholder="Поиск по названию или описанию"[^>]*aria-label="Поиск техник">/);
    assert.doesNotMatch(panel.innerHTML, /<label[^>]*>Поиск/);
    assert.match(panel.innerHTML, new RegExp(`Все ${MONK_TECHNIQUES.length}`));
    assert.match(panel.innerHTML, /До 13 ур\. \(/);
    assert.match(panel.innerHTML, /С 18 ур\. \(/);
    assert.match(panel.innerHTML, /<details class="fold technique-card__status">/);
  });
});

test("S6.3: preparation mode has level banner and count box", () => {
  const state = structuredClone(sara);
  state.profile.level = 13;
  state.monk.processedLevel = 12;
  state.monk.replacementEntitlements = [];
  state.ui = state.ui ?? {};
  state.ui.techniques = { ...(state.ui.techniques ?? {}), mode: "prepare" };
  withTechniquesDom(state, (panel) => {
    assert.match(panel.innerHTML, /<div class="tbanner sara-status" role="status">/);
    assert.match(panel.innerHTML, /<div class="cntbox">/);
    assert.match(panel.innerHTML, /Новые техники 13 уровня:/);
  });
});
