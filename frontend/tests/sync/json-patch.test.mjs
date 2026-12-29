import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { applyPatch, PatchError, splitPointer } from "../../scripts/sync/json-patch.js";

const VECTORS = JSON.parse(
  readFileSync(new URL("../../../docs/sync-test-vectors.json", import.meta.url), "utf8")
);

for (const entry of VECTORS.patch_cases) {
  test(`patch vector: ${entry.name}`, () => {
    const original = structuredClone(entry.doc);
    if (entry.error) {
      assert.throws(() => applyPatch(entry.doc, entry.patch), PatchError);
    } else {
      assert.deepEqual(applyPatch(entry.doc, entry.patch), entry.result);
    }
    assert.deepEqual(entry.doc, original);
  });
}

test("split pointer unescapes tokens", () => {
  assert.deepEqual(splitPointer("/a~1b/m~0n"), ["a/b", "m~n"]);
  assert.deepEqual(splitPointer("/"), [""]);
});

test("applied values are copies of the input values", () => {
  const value = { x: [1] };
  const result = applyPatch({ a: 0 }, [{ op: "replace", path: "/a", value }]);
  value.x.push(2);
  assert.deepEqual(result, { a: { x: [1] } });
});
