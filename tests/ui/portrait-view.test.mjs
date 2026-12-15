import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { clampPortraitView, readPortraitView, writePortraitView } from "../../scripts/portrait-view.js";

const KEY = "character-sheet:portrait-view:v1";

function installStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
  return values;
}

test("P1a scale lower bound is 0.5 and upper bound stays 3", () => {
  assert.equal(clampPortraitView({ scale: 0.5, x: 0, y: 0 }, 1).scale, 0.5);
  assert.equal(clampPortraitView({ scale: 0.4 }, 1).scale, 0.5);
  assert.equal(clampPortraitView({ scale: 3.1 }, 1).scale, 3);
  assert.equal(clampPortraitView({ scale: "abc" }, 1).scale, 1);
  assert.equal(clampPortraitView({}, 1).scale, 1);
  assert.equal(clampPortraitView({ scale: 2 }, 1).scale, 2);
});

test("P1a scale below 1 keeps the photo centred", () => {
  assert.deepEqual(clampPortraitView({ scale: 0.5, x: 30, y: -30 }, 1), { scale: 0.5, x: 0, y: 0 });
});

test("P1a stored values and half scale round trip, reset removes the record", () => {
  const values = installStorage({
    [KEY]: JSON.stringify({ "sara-velaris": { scale: 2, x: 10, y: -5 } }),
  });
  assert.deepEqual(readPortraitView("sara-velaris"), { scale: 2, x: 10, y: -5 });
  writePortraitView("sara-velaris", { scale: 0.5, x: 0, y: 0 });
  assert.equal(readPortraitView("sara-velaris").scale, 0.5);
  writePortraitView("sara-velaris", { x: 0, y: 0, scale: 1 });
  assert.equal(JSON.parse(values.get(KEY))["sara-velaris"], undefined);
  assert.deepEqual(readPortraitView("sara-velaris"), { scale: 1, x: 0, y: 0 });
});

test("P1a editor slider spans 50-300 percent (DOM-free source guard)", () => {
  const source = readFileSync(new URL("../../scripts/portrait-editor.js", import.meta.url), "utf8");
  assert.match(source, /type="range" min="50" max="300" step="5" value="100" data-portrait-editor-scale/);
  assert.doesNotMatch(source, /min="100"/);
});
