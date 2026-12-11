import test from "node:test";
import assert from "node:assert/strict";
import { sara } from "../../data/sara.js";
import { MONK_TECHNIQUES } from "../../data/monk-techniques.js";
import * as tech from "../../scripts/render/render-techniques.js";
import * as ru from "../../scripts/presentation/ru.js";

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

test("U3.1: mine techniques are grouped in battle role order", () => {
  const state = structuredClone(sara);
  const ids = new Set([
    ...(state.monk.ordinaryTechniqueIds ?? []),
    ...Object.values(state.monk.signatureTechniqueSlots ?? {}),
  ]);
  const groups = tech.groupMineTechniques(MONK_TECHNIQUES, ids);
  assert.deepEqual(groups.map((group) => group.entries.length), [4, 2, 1, 1, 2]);
  assert.deepEqual(groups.map((group) => group.label), [
    "После попадания",
    "Реакции",
    "Бонусное действие",
    "Действие",
    "Броски и пассивные",
  ]);
});

test("U3.2-U3.6: mine markup contains 10 grouped rows, belt DC and ordinary count", () => {
  const state = structuredClone(sara);
  withTechniquesDom(state, (panel) => {
    assert.equal((panel.innerHTML.match(/data-technique-card/g) ?? []).length, 10);
    assert.equal((panel.innerHTML.match(/data-technique-group=/g) ?? []).length, 5);
    assert.match(panel.innerHTML, /СЛ техник 19/);
    assert.match(panel.innerHTML, /с Поясом/);
    assert.match(panel.innerHTML, /7\/8/);
    assert.doesNotMatch(panel.innerHTML, /Источник:|пульт|Оригинал и источник/);

    for (const name of ["stunning-strike", "crippling-strike"]) {
      assert.match(panel.innerHTML, new RegExp(`${name}|${name}`));
    }
  });

  const withoutBelt = structuredClone(sara);
  const belt = withoutBelt.inventory.items.find((item) => item.id === "dragonhide-belt-plus-2");
  belt.equipped = false;
  belt.attuned = false;
  withTechniquesDom(withoutBelt, (panel) => {
    assert.match(panel.innerHTML, /СЛ техник 17/);
    assert.match(panel.innerHTML, /без Пояса/);
  });
});

test("U3.7: save filters and draft helpers are deterministic", () => {
  const selected = new Set([
    "ll-monk:slowing-strike",
    "ll-monk:stunning-strike",
  ]);
  const card = {
    text: "Атака",
    source: "expanded",
    type: "active",
    selected: "true",
    available: "true",
    level: 5,
    targetSave: ru.getTechniqueTargetSave("ll-monk:slowing-strike"),
  };
  assert.equal(tech.matchesTechniqueFilters(card, {
    mode: "mine",
    targetSave: "wisdom",
    filter: "all",
    levelFilter: "all",
    source: "all",
    type: "all",
    searchQuery: "",
  }), true);
  assert.deepEqual(tech.toggleDraftTechniqueIds(["a"], "b", "select"), ["a", "b"]);
  assert.deepEqual(tech.toggleDraftTechniqueIds(["a", "b"], "b", "select"), ["a", "b"]);
  assert.deepEqual(tech.toggleDraftTechniqueIds(["a", "b"], "a", "remove"), ["b"]);

  const pending = {
    baseRevision: 3,
    draft: { ordinaryTechniqueIds: ["a"] },
  };
  assert.equal(tech.applyDraftToggle(pending, "b", "select", 3), true);
  assert.deepEqual(pending.draft.ordinaryTechniqueIds, ["a", "b"]);
  assert.equal(tech.applyDraftToggle(pending, "a", "remove", 2), false);
  assert.deepEqual(pending.draft.ordinaryTechniqueIds, ["a", "b"]);
});

test("U3.11: catalog has no source/type selects and offers filter chips", () => {
  const state = structuredClone(sara);
  state.ui = state.ui ?? {};
  state.ui.techniques = { ...(state.ui.techniques ?? {}), mode: "catalog" };
  withTechniquesDom(state, (panel) => {
    assert.doesNotMatch(panel.innerHTML, /data-technique-view="source"|data-technique-view="type"/);
    assert.match(panel.innerHTML, /data-technique-filter="all"/);
    assert.match(panel.innerHTML, /data-technique-level="all"/);
  });
});

test("U3.12: befuddling strike keeps its current Russian name", () => {
  const entry = MONK_TECHNIQUES.find((item) => item.id === "ll-monk:befuddling-strike");
  assert.equal(entry.nameRu, "Ошеломляющий разум удар");
});
