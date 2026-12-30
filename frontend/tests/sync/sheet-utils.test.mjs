import test from "node:test";
import assert from "node:assert/strict";
import { sameSheet, valueAt } from "../../scripts/sync/sheet-utils.js";

test("W3a: valueAt reads nested objects and arrays by JSON pointer", () => {
  const sheet = { combat: { hp: { current: 7 } }, items: [{ n: 1 }, { n: 2 }], "a/b": { "c~d": 3 } };
  assert.equal(valueAt(sheet, "/combat/hp/current"), 7);
  assert.deepEqual(valueAt(sheet, "/combat/hp"), { current: 7 });
  assert.equal(valueAt(sheet, "/items/1/n"), 2);
  assert.equal(valueAt(sheet, "/a~1b/c~0d"), 3);
});

test("W3a: valueAt returns undefined for missing paths and non-containers", () => {
  const sheet = { combat: { hp: null }, name: "x" };
  assert.equal(valueAt(sheet, "/combat/ki"), undefined);
  assert.equal(valueAt(sheet, "/combat/hp/current"), undefined);
  assert.equal(valueAt(sheet, "/name/length"), undefined);
  assert.equal(valueAt(null, "/a"), undefined);
});

test("W3a: sameSheet is exported from the shared module", () => {
  assert.equal(sameSheet({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] }), true);
  assert.equal(sameSheet(undefined, undefined), true);
  assert.equal(sameSheet({ a: 1 }, { a: undefined }), false);
});
