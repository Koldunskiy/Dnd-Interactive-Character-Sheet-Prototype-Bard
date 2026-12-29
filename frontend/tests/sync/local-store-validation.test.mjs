import test from "node:test";
import assert from "node:assert/strict";

import {
  MAX_PATCH_OPS,
  createOp,
  normalizeCharacterRecord,
  openLocalStore,
  validatePatch
} from "../../scripts/sync/local-store.js";

const good = [{ op: "replace", path: "/combat/hp/current", value: 40 }];

test("WAVE1-C1: a valid patch passes and remove needs no value", () => {
  assert.equal(validatePatch(good), good);
  assert.doesNotThrow(() => validatePatch([{ op: "remove", path: "/notes/0" }]));
});

test("WAVE1-C1: invalid patches are rejected", () => {
  assert.throws(() => validatePatch([]), TypeError);
  assert.throws(() => validatePatch("x"), TypeError);
  assert.throws(() => validatePatch([{ op: "move", path: "/a", value: 1 }]), TypeError);
  assert.throws(() => validatePatch([{ op: "replace", path: "a", value: 1 }]), TypeError);
  assert.throws(() => validatePatch([{ op: "replace", path: "/a" }]), TypeError);
  assert.throws(() => validatePatch([null]), TypeError);
  const tooMany = Array.from({ length: MAX_PATCH_OPS + 1 }, () => good[0]);
  assert.throws(() => validatePatch(tooMany), RangeError);
});

test("WAVE1-C1: the ui subtree is never synchronised, similar names are fine", () => {
  assert.throws(() => validatePatch([{ op: "replace", path: "/ui", value: {} }]), /\/ui/);
  assert.throws(() => validatePatch([{ op: "replace", path: "/ui/turn", value: 1 }]), /\/ui/);
  assert.doesNotThrow(() => validatePatch([{ op: "replace", path: "/uid", value: 1 }]));
});

test("WAVE1-C1: createOp fills defaults, copies the patch and validates fields", () => {
  const op = createOp({ characterId: "c1", baseVersion: 3, patch: good });
  assert.match(op.opId, /^[0-9a-f-]{36}$/);
  assert.equal(typeof op.createdAt, "number");
  assert.notEqual(op.patch, good);
  assert.deepEqual(op.patch, good);
  const again = createOp({ characterId: "c1", baseVersion: 3, patch: good, opId: op.opId });
  assert.equal(again.opId, op.opId);
  assert.throws(() => createOp({ characterId: "", baseVersion: 0, patch: good }), TypeError);
  assert.throws(() => createOp({ characterId: "c1", baseVersion: -1, patch: good }), TypeError);
  assert.throws(() => createOp({ characterId: "c1", baseVersion: 1.5, patch: good }), TypeError);
});

test("WAVE1-C1: character records are normalised, cloned and reject ui data", () => {
  const data = { combat: { hp: { current: 5 } } };
  const record = normalizeCharacterRecord({ id: "c1", name: "A", data });
  assert.equal(record.baseVersion, 0);
  assert.equal(record.dirty, false);
  assert.equal(record.clientKey, null);
  data.combat.hp.current = 99;
  assert.equal(record.data.combat.hp.current, 5);
  assert.throws(() => normalizeCharacterRecord({ id: "c1", data: { ui: {} } }), /ui/);
  assert.throws(() => normalizeCharacterRecord({ id: "", data: {} }), TypeError);
  assert.throws(() => normalizeCharacterRecord({ id: "c1", data: [] }), TypeError);
  assert.throws(() => normalizeCharacterRecord({ id: "c1", data: {}, baseVersion: -1 }), TypeError);
});

test("WAVE1-C1: opening without IndexedDB fails with a clear error", async () => {
  await assert.rejects(openLocalStore({ indexedDB: undefined }), /IndexedDB is not available/);
});
