import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { sara } from "../../data/sara.js";
import {
  applyPortraitView,
  clampPortraitView,
  readPortraitViewRaw,
} from "../../scripts/portrait-view.js";
import { concentrationLabelRu } from "../../scripts/presentation/ru.js";
import { getSaraHudModel } from "../../scripts/render/sara-hud.js";
import { getSaraBattleCommandRegistry, spellTitleRu } from "../../scripts/battle/command-registry.js";

const root = resolve(import.meta.dirname, "../..");

test("W5 level 10 fixes place open-hand strike and many forms at level 10", () => {
  const openHandStrike = sara.classFeatures.find((feature) => feature.id === "open-hand-strike");
  const masterOfManyForms = sara.classFeatures.find((feature) => feature.id === "master-of-many-forms");

  assert.equal(openHandStrike?.level, 10);
  assert.equal(openHandStrike?.text,
    "При критическом попадании безоружной атакой цель совершает с помехой спасбросок, вызванный именно этой атакой.");
  assert.equal(masterOfManyForms?.level, 10);
  assert.equal(masterOfManyForms?.text,
    "После 10 минут практики во время долгого отдыха можно заменить одну обычную технику; техники подкласса меняются только по согласованному правилу повышения уровня.");

  assert.equal(sara.classFeatures.find((feature) => feature.id === "open-hand-techniques")?.level, 3);
  assert.equal(sara.classFeatures.find((feature) => feature.id === "master-of-open-hand")?.level, 17);
  assert.equal(sara.classFeatures.find((feature) => feature.id === "technique-10")?.level, 18);
  const levels = sara.classFeatures.map((feature) => Number(feature.level));
  assert.deepEqual(levels, [...levels].sort((left, right) => left - right),
    "classFeatures must be ordered by level ascending");
});

test("W5 portrait clamp uses cover dimensions for both axes", () => {
  const cases = [
    [2, 1, 50, 0],
    [2, 2, 150, 50],
    [0.5, 1, 0, 50],
    [0.5, 2, 50, 150],
    [1, 2, 50, 50],
  ];
  for (const [aspect, scale, limitX, limitY] of cases) {
    assert.deepEqual(clampPortraitView({ x: limitX + 100, y: limitY + 100, scale }, aspect),
      { scale, x: limitX, y: limitY });
    assert.deepEqual(clampPortraitView({ x: -limitX - 100, y: -limitY - 100, scale }, aspect),
      { scale, x: limitX === 0 ? 0 : -limitX, y: limitY === 0 ? 0 : -limitY });
  }
});

test("W5 portrait CSS uses percentage cover sizing and no pixel variables", async () => {
  const css = await readFile(resolve(root, "styles/sara-ux-bridge.css"), "utf8");
  assert.doesNotMatch(css, /--ava-media-width|--ava-media-height|--ava-x-offset|--ava-y-offset/);

  const values = new Map();
  const media = { style: {} };
  applyPortraitView({
    style: { setProperty: (name, value) => values.set(name, value) },
    querySelector: () => media,
  }, { x: 12, y: -20, scale: 1.5 }, { width: 100, height: 200 });

  assert.equal(media.style.width, "150%");
  assert.equal(media.style.height, "300%");
  assert.equal(media.style.left, "62%");
  assert.equal(media.style.top, "30%");
});

test("W5 portrait editor reads raw saved vertical pan for a tall image", () => {
  const originalLocalStorage = globalThis.localStorage;
  try {
    globalThis.localStorage = {
      getItem: () => JSON.stringify({
        sara: { x: 0, y: 40, scale: 1 },
      }),
    };

    const raw = readPortraitViewRaw("sara");
    assert.deepEqual(raw, { x: 0, y: 40, scale: 1 });
    assert.deepEqual(clampPortraitView(raw, 1 / 2), { x: 0, y: 40, scale: 1 });
  } finally {
    globalThis.localStorage = originalLocalStorage;
  }
});

test("W5 portrait load preserves raw tall-image pan until dimensions arrive", () => {
  const listeners = new Map();
  const media = {
    style: {},
    dataset: {},
    naturalWidth: 0,
    naturalHeight: 0,
    addEventListener: (name, handler) => listeners.set(name, handler),
  };
  const element = {
    style: { setProperty() {} },
    querySelector: () => media,
  };

  applyPortraitView(element, { x: 0, y: 40, scale: 1 });
  assert.equal(element.portraitView.y, 40);

  media.naturalWidth = 100;
  media.naturalHeight = 200;
  listeners.get("load")();

  assert.equal(media.style.top, "90%");
  assert.equal(element.portraitView.y, 40);
});

test("W5 concentration labels resolve technique, spell and unknown values", () => {
  assert.equal(concentrationLabelRu("ll-monk:conjure-previous-life"), "Призыв прошлой жизни");
  assert.equal(concentrationLabelRu("suggestion-2014"), "Внушение");
  assert.equal(concentrationLabelRu("hypnotic-pattern-2014"), "Гипнотический узор");
  assert.equal(concentrationLabelRu("unknown-effect"), "unknown-effect");
  for (const value of ["", null, "   "]) assert.equal(concentrationLabelRu(value), "");
});

test("W5 HUD and command reason use Russian concentration labels", () => {
  const state = structuredClone(sara);
  state.combat.concentration = "suggestion-2014";
  const before = structuredClone(state.combat.concentration);
  assert.equal(getSaraHudModel(state).concentration, "Внушение");
  assert.equal(state.combat.concentration, before);

  assert.equal(spellTitleRu("poison-spray-2014"), "Ядовитые брызги");
  assert.equal(spellTitleRu("animal-friendship-2014"), "Дружба с животными");
  assert.equal(spellTitleRu("suggestion-2014"), "Внушение");
  const suggestion = getSaraBattleCommandRegistry(state)
    .find((entry) => entry.id === "racial-spell:suggestion-2014");
  assert.match(suggestion.availability.reasonRu, /Внушение/);
  assert.doesNotMatch(suggestion.availability.reasonRu, /suggestion-2014/);
});