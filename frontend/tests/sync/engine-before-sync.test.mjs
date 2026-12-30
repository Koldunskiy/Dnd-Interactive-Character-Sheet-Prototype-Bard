import test from "node:test";
import assert from "node:assert/strict";
import { createSyncEngine } from "../../scripts/sync/engine.js";
import { createMemoryStore } from "../helpers/memory-store.mjs";

globalThis.fetch = async () => {
  throw new Error("unexpected network access");
};

function fakeApi(log) {
  return {
    async get(path) {
      log.push(`GET ${path}`);
      return { items: [], next_cursor: 0, has_more: false };
    },
    async post(path) {
      log.push(`POST ${path}`);
      throw new Error("no post expected");
    }
  };
}

test("beforeSync runs before the first request of every sync", async () => {
  const log = [];
  const engine = createSyncEngine({
    api: fakeApi(log),
    store: createMemoryStore(),
    deviceId: "device-1",
    beforeSync: async () => {
      log.push("before");
    }
  });
  await engine.sync();
  assert.deepEqual(log, ["before", "GET /sync/pull", "GET /sync/pull"]);
  await engine.sync();
  assert.equal(log.filter((entry) => entry === "before").length, 2);
});

test("a failing beforeSync rejects the sync before any request", async () => {
  const log = [];
  const engine = createSyncEngine({
    api: fakeApi(log),
    store: createMemoryStore(),
    deviceId: "device-1",
    beforeSync: async () => {
      throw new Error("boom");
    }
  });
  await assert.rejects(engine.sync(), /boom/);
  assert.deepEqual(log, []);
});

test("beforeSync must be a function", () => {
  assert.throws(
    () =>
      createSyncEngine({
        api: fakeApi([]),
        store: createMemoryStore(),
        deviceId: "device-1",
        beforeSync: 5
      }),
    TypeError
  );
});
