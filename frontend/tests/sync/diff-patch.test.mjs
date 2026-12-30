import test from "node:test";
import assert from "node:assert/strict";
import { listCharacterDescriptors } from "../../scripts/characters.js";
import {
  MAX_PATCH_PATH_LENGTH,
  buildPatch,
  toSheetData
} from "../../scripts/sync/diff-patch.js";
import { applyPatch } from "../../scripts/sync/json-patch.js";
import { validatePatch } from "../../scripts/sync/local-store.js";

const before = () => ({
  profile: { id: "x", level: 3 },
  combat: { hp: { current: 20, max: 20 }, ki: { current: 4 } },
  notes: ["a"],
  ui: { tab: "sheet" }
});

const after = () => ({
  profile: { id: "x", level: 4 },
  combat: { hp: { current: 15, max: 20 } },
  notes: ["a", "b"],
  extra: { n: 1 },
  ui: { tab: "melee" }
});

test("toSheetData drops the top-level ui key and non-JSON values and returns a deep copy", () => {
  const input = { a: undefined, b: { c: 1 }, ui: { x: 1 }, d: [1, { e: undefined }] };
  const data = toSheetData(input);
  assert.deepEqual(data, { b: { c: 1 }, d: [1, {}] });
  data.b.c = 2;
  assert.equal(input.b.c, 1);
  assert.throws(() => toSheetData(null), TypeError);
  assert.throws(() => toSheetData([]), TypeError);
});

test("buildPatch describes changes as add, replace and remove and replays to the new data", () => {
  const patch = buildPatch(before(), after());
  assert.deepEqual(patch, [
    { op: "replace", path: "/combat/hp/current", value: 15 },
    { op: "remove", path: "/combat/ki" },
    { op: "add", path: "/extra", value: { n: 1 } },
    { op: "replace", path: "/notes", value: ["a", "b"] },
    { op: "replace", path: "/profile/level", value: 4 }
  ]);
  assert.deepEqual(applyPatch(toSheetData(before()), patch), toSheetData(after()));
});

test("buildPatch returns an empty patch for equal data and for ui-only changes", () => {
  assert.deepEqual(buildPatch(before(), before()), []);
  const uiOnly = before();
  uiOnly.ui = { tab: "lore" };
  assert.deepEqual(buildPatch(before(), uiOnly), []);
});

test("buildPatch output is accepted by validatePatch and never touches ui", () => {
  const patch = buildPatch(before(), after());
  assert.doesNotThrow(() => validatePatch(patch));
  assert.equal(
    patch.some((entry) => entry.path === "/ui" || entry.path.startsWith("/ui/")),
    false
  );
});

test("keys with slash and tilde are escaped in JSON pointers", () => {
  const first = { m: { "a/b": 1, "c~d": 1 } };
  const second = { m: { "a/b": 2, "c~d": 2 } };
  const patch = buildPatch(first, second);
  assert.deepEqual(patch, [
    { op: "replace", path: "/m/a~1b", value: 2 },
    { op: "replace", path: "/m/c~0d", value: 2 }
  ]);
  assert.deepEqual(applyPatch(first, patch), second);
});

test("more than 200 operations collapse into one replace of the top-level key", () => {
  const keys = Array.from({ length: 250 }, (_, index) => `k${index}`);
  const first = { bag: Object.fromEntries(keys.map((key) => [key, 0])) };
  const second = { bag: Object.fromEntries(keys.map((key) => [key, 1])) };
  const patch = buildPatch(first, second);
  assert.deepEqual(patch, [{ op: "replace", path: "/bag", value: second.bag }]);
  assert.deepEqual(applyPatch(first, patch), second);
});

test("a path longer than the server limit collapses to the parent key", () => {
  const longKey = "k".repeat(MAX_PATCH_PATH_LENGTH + 88);
  const first = { a: { [longKey]: 1 } };
  const second = { a: { [longKey]: 2 } };
  assert.deepEqual(buildPatch(first, second), [{ op: "replace", path: "/a", value: second.a }]);
});

test("a change that cannot fit even at the top level is reported instead of truncated", () => {
  const longKey = "k".repeat(MAX_PATCH_PATH_LENGTH + 88);
  assert.throws(() => buildPatch({ [longKey]: 1 }, { [longKey]: 2 }), RangeError);
});

test("every bundled character fits the server size limit and has no ui key in its sheet data", () => {
  const encoder = new TextEncoder();
  for (const descriptor of listCharacterDescriptors()) {
    const data = toSheetData(descriptor.defaults);
    const bytes = encoder.encode(JSON.stringify(data)).length;
    assert.ok(bytes < 256 * 1024, `${descriptor.id} is ${bytes} bytes`);
    assert.equal(Object.hasOwn(data, "ui"), false);
  }
});
