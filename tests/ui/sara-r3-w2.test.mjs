import assert from "node:assert/strict";
import test from "node:test";
import {
  applyPortraitView, clampPortraitView, readPortraitView, writePortraitView,
} from "../../scripts/portrait-view.js";

test("portrait view is clamped to what keeps the circle covered", () => {
  assert.deepEqual(clampPortraitView({ x: 40, y: -40, scale: 1 }), { scale: 1, x: 0, y: 0 });
  assert.deepEqual(clampPortraitView({ x: 40, y: -90, scale: 2 }), { scale: 2, x: 40, y: -50 });
  assert.equal(clampPortraitView({ scale: 9 }).scale, 3);
  assert.equal(clampPortraitView({ scale: "bad" }).scale, 1);
});

test("portrait view is stored per character and defaults are not persisted", () => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
  };
  try {
    writePortraitView("sara-velaris", { x: 10, y: -20, scale: 2 });
    assert.deepEqual(readPortraitView("sara-velaris"), { scale: 2, x: 10, y: -20 });
    assert.deepEqual(readPortraitView("aurelia"), { scale: 1, x: 0, y: 0 });
    writePortraitView("sara-velaris", { x: 0, y: 0, scale: 1 });
    assert.equal(JSON.parse(store.get("character-sheet:portrait-view:v1"))["sara-velaris"], undefined);
  } finally {
    delete globalThis.localStorage;
  }
});

test("portrait view is applied through CSS variables", () => {
  const values = new Map();
  const element = { style: { setProperty: (name, value) => values.set(name, value) } };
  applyPortraitView(element, { x: 12, y: -8, scale: 1.5 });
  assert.equal(values.get("--ava-x"), "12%");
  assert.equal(values.get("--ava-y"), "-8%");
  assert.equal(values.get("--ava-scale"), "1.5");
});
