import test from "node:test";
import assert from "node:assert/strict";
import { sara } from "../../data/sara.js";
import { MONK_TECHNIQUES } from "../../data/monk-techniques.js";
import * as tech from "../../scripts/render/render-techniques.js";
import * as ru from "../../scripts/presentation/ru.js";

function withPanelDom(panelId, render, state) {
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

test("U3.1: mine techniques are grouped in battle role order", () => {
  const state = structuredClone(sara);
  const ids = new Set([...(state.monk.ordinaryTechniqueIds ?? []),
    ...Object.values(state.monk.signatureTechniqueSlots ?? {})]);
  const groups = tech.groupMineTechniques(MONK_TECHNIQUES, ids);
  assert.deepEqual(groups.map((group) => group.entries.length), [4, 2, 1, 1, 2]);
  assert.deepEqual(groups.map((group) => group.label),
    ["После попадания", "Реакции", "Бонусное действие", "Действие", "Броски и пассивные"]);
});

test("U3.2-U3.6: mine markup contains cards, belt DC and ordinary count", () => {
  const markup = withPanelDom("techniquesPanel", tech.renderTechniquesPanel, structuredClone(sara));
  assert.equal((markup.match(/data-technique-card/g) ?? []).length, 10);
  assert.equal((markup.match(/data-technique-group=/g) ?? []).length, 5);
  assert.match(markup, /СЛ техник 19/);
  assert.match(markup, /с Поясом/);
  assert.match(markup, /7\/8/);
  assert.doesNotMatch(markup, /Шпаргалка|Справочник|Подготовка|data-technique-tab=/);
});

test("U3.7: save filters and draft helpers are deterministic", () => {
  const card = { text: "Атака", source: "expanded", type: "active", selected: "true",
    available: "true", level: 5, targetSave: ru.getTechniqueTargetSave("ll-monk:slowing-strike"),
    activationGroup: "hit" };
  assert.equal(tech.matchesTechniqueFilters(card, {
    mode: "mine", targetSave: "wisdom", filter: "all", levelFilter: "all",
    source: "all", type: "all", searchQuery: "", activation: "all",
  }), true);
  assert.deepEqual(tech.toggleDraftTechniqueIds(["a"], "b", "select"), ["a", "b"]);
  assert.deepEqual(tech.toggleDraftTechniqueIds(["a", "b"], "a", "remove"), ["b"]);
});

test("U3.11-U3.15: Book has catalog chips and activation filtering", () => {
  const markup = withPanelDom("techniqueBookPanel", tech.renderTechniqueBookPanel, structuredClone(sara));
  assert.doesNotMatch(markup, /data-technique-view="source"|data-technique-view="type"/);
  assert.match(markup, /data-technique-filter="all"/);
  assert.match(markup, /data-technique-level="all"/);
  assert.match(markup, /data-technique-activation="all"/);
  assert.equal((markup.match(/data-technique-card/g) ?? []).length, MONK_TECHNIQUES.length);
  for (const id of ["hit", "reaction", "bonus", "action", "other"]) {
    assert.match(markup, new RegExp(`data-technique-activation="${id}"`));
  }
});

test("U3.12: befuddling strike keeps its Russian name", () => {
  const entry = MONK_TECHNIQUES.find((item) => item.id === "ll-monk:befuddling-strike");
  assert.equal(entry.nameRu, "Ошеломляющий разум удар");
});
