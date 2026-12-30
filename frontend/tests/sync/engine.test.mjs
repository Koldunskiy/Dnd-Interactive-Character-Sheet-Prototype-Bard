import test from "node:test";
import assert from "node:assert/strict";
import { ApiError, NetworkError } from "../../scripts/api/errors.js";
import {
  backoffDelay,
  createSyncEngine,
  getOrCreateDeviceId,
  isRetryable
} from "../../scripts/sync/engine.js";
import { createMemoryStore } from "../helpers/memory-store.mjs";

const SHEET = () => ({
  profile: { id: "hero", level: 3 },
  combat: { hp: { current: 20, max: 20 }, initiative: 2 },
  notes: ["one"]
});

function emptyPull(cursor = 0) {
  return { items: [], next_cursor: cursor, has_more: false };
}

function scriptedApi({ push = [], pull = [], create = [] } = {}) {
  const calls = { push: [], pull: [], create: [] };
  const pushQueue = [...push];
  const pullQueue = [...pull];
  const createQueue = [...create];
  return {
    calls,
    async post(requestPath, body, options) {
      if (requestPath === "/characters") {
        calls.create.push(structuredClone(body));
        const created = createQueue.shift();
        if (created instanceof Error) throw created;
        return created;
      }
      assert.equal(requestPath, "/sync/push");
      calls.push.push({ body: structuredClone(body), key: options?.idempotencyKey });
      const next = pushQueue.shift();
      if (next instanceof Error) throw next;
      return typeof next === "function" ? next(body) : next;
    },
    async get(requestPath, options) {
      assert.equal(requestPath, "/sync/pull");
      calls.pull.push(structuredClone(options.query));
      const next = pullQueue.shift() ?? emptyPull(options.query.cursor);
      if (next instanceof Error) throw next;
      return next;
    }
  };
}

async function seedCharacter(store, id = "c1", baseVersion = 5) {
  await store.putCharacter({ id, clientKey: id, name: id, data: SHEET(), baseVersion });
}

async function queueOp(store, id, patch, opId) {
  const record = await store.getCharacter(id);
  return store.commitLocalChange(record, { characterId: id, baseVersion: record.baseVersion, patch, opId });
}

function makeEngine(overrides = {}) {
  const store = overrides.store ?? createMemoryStore();
  const sleeps = [];
  let counter = 0;
  const events = [];
  const engine = createSyncEngine({
    api: overrides.api,
    store,
    deviceId: "device-1",
    randomId: () => `key-${(counter += 1)}`,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    random: () => 0.5,
    maxAttempts: overrides.maxAttempts ?? 4,
    onEvent: (event) => events.push(event)
  });
  return { engine, store, sleeps, events };
}

const hp = (value) => [{ op: "replace", path: "/combat/hp/current", value }];
const applied = (opId, version, extra = {}) => ({
  op_id: opId,
  status: "applied",
  version,
  change_seq: version,
  rebased: false,
  ...extra
});

test("backoff doubles up to 60 seconds with plus or minus 20 percent jitter", () => {
  assert.equal(backoffDelay(0, () => 0.5), 1000);
  assert.equal(backoffDelay(3, () => 0.5), 8000);
  assert.equal(backoffDelay(20, () => 0.5), 60000);
  assert.equal(backoffDelay(0, () => 0), 800);
  assert.equal(backoffDelay(0, () => 1), 1200);
});

test("only transient failures are retried", () => {
  const api = (status, code) => new ApiError({ status, code, message: "x" });
  assert.equal(isRetryable(new NetworkError()), true);
  assert.equal(isRetryable(api(500, "internal_error")), true);
  assert.equal(isRetryable(api(429, "rate_limited")), true);
  assert.equal(isRetryable(api(409, "in_progress")), true);
  assert.equal(isRetryable(api(409, "version_conflict")), false);
  assert.equal(isRetryable(api(422, "validation_error")), false);
  assert.equal(isRetryable(api(401, "unauthorized")), false);
});

test("the device id is created once and then reused", async () => {
  const store = createMemoryStore();
  const first = await getOrCreateDeviceId(store, () => "dev-a");
  const second = await getOrCreateDeviceId(store, () => "dev-b");
  assert.equal(first, "dev-a");
  assert.equal(second, "dev-a");
});

test("push sends the first operation per character with the stored base version", async () => {
  const store = createMemoryStore();
  await seedCharacter(store, "c1", 5);
  await seedCharacter(store, "c2", 9);
  await queueOp(store, "c1", hp(18), "op-1");
  await queueOp(store, "c1", hp(15), "op-2");
  await queueOp(store, "c2", hp(10), "op-3");
  const api = scriptedApi({
    push: [
      { results: [applied("op-1", 6), applied("op-3", 10)] },
      { results: [applied("op-2", 7)] }
    ]
  });
  const { engine } = makeEngine({ api, store });
  const summary = await engine.sync();
  assert.equal(summary.status, "ok");
  assert.equal(summary.pushed, 3);
  assert.deepEqual(
    api.calls.push[0].body.changes.map((c) => [c.op_id, c.base_version]),
    [
      ["op-1", 5],
      ["op-3", 9]
    ]
  );
  assert.deepEqual(
    api.calls.push[1].body.changes.map((c) => [c.op_id, c.base_version]),
    [["op-2", 6]]
  );
  assert.equal(api.calls.push[0].body.device_id, "device-1");
  assert.notEqual(api.calls.push[0].key, api.calls.push[1].key);
  assert.deepEqual(await store.listOps(), []);
  const record = await store.getCharacter("c1");
  assert.equal(record.baseVersion, 7);
  assert.equal(record.dirty, false);
});

test("a transient failure is retried with the same key and body and backoff", async () => {
  const store = createMemoryStore();
  await seedCharacter(store);
  await queueOp(store, "c1", hp(18), "op-1");
  const api = scriptedApi({
    push: [new NetworkError(), new ApiError({ status: 503, code: "x", message: "x" }), { results: [applied("op-1", 6)] }]
  });
  const { engine, sleeps } = makeEngine({ api, store });
  const summary = await engine.sync();
  assert.equal(summary.status, "ok");
  assert.equal(api.calls.push.length, 3);
  assert.equal(new Set(api.calls.push.map((call) => call.key)).size, 1);
  assert.equal(new Set(api.calls.push.map((call) => JSON.stringify(call.body))).size, 1);
  assert.deepEqual(sleeps, [1000, 2000]);
});

test("after giving up offline the same batch and key are reused on the next sync", async () => {
  const store = createMemoryStore();
  await seedCharacter(store);
  await queueOp(store, "c1", hp(18), "op-1");
  const failing = scriptedApi({ push: Array.from({ length: 4 }, () => new NetworkError()) });
  const first = makeEngine({ api: failing, store, maxAttempts: 4 });
  assert.equal((await first.engine.sync()).status, "offline");
  const key = failing.calls.push[0].key;
  assert.equal((await store.listOps()).length, 1);

  const working = scriptedApi({ push: [{ results: [applied("op-1", 6)] }] });
  const second = makeEngine({ api: working, store });
  assert.equal((await second.engine.sync()).status, "ok");
  assert.equal(working.calls.push[0].key, key);
  assert.deepEqual(await store.listOps(), []);
});

test("a client error rejects the batch without retrying", async () => {
  const store = createMemoryStore();
  await seedCharacter(store);
  await queueOp(store, "c1", hp(18), "op-1");
  const api = scriptedApi({
    push: [new ApiError({ status: 422, code: "validation_error", message: "bad" })]
  });
  const { engine, events } = makeEngine({ api, store });
  const summary = await engine.sync();
  assert.equal(summary.status, "ok");
  assert.equal(summary.rejected, 1);
  assert.equal(api.calls.push.length, 1);
  assert.deepEqual(await store.listOps(), []);
  const state = await engine.getState();
  assert.equal(state.rejected[0].opId, "op-1");
  assert.equal(events[0].type, "rejected");
});

test("an expired session stops the sync and keeps the queue", async () => {
  const store = createMemoryStore();
  await seedCharacter(store);
  await queueOp(store, "c1", hp(18), "op-1");
  const api = scriptedApi({
    push: [new ApiError({ status: 401, code: "unauthorized", message: "Session expired" })]
  });
  const { engine } = makeEngine({ api, store });
  assert.equal((await engine.sync()).status, "auth_lost");
  assert.equal((await store.listOps()).length, 1);
});

test("a rejected change does not stop the other changes in the batch", async () => {
  const store = createMemoryStore();
  await seedCharacter(store, "c1", 5);
  await seedCharacter(store, "c2", 5);
  await queueOp(store, "c1", hp(18), "op-1");
  await queueOp(store, "c2", hp(18), "op-2");
  const api = scriptedApi({
    push: [
      {
        results: [
          { op_id: "op-1", status: "rejected", error: { code: "invalid_patch", message: "bad" } },
          applied("op-2", 6)
        ]
      }
    ]
  });
  const { engine } = makeEngine({ api, store });
  const summary = await engine.sync();
  assert.equal(summary.pushed, 1);
  assert.equal(summary.rejected, 1);
  assert.deepEqual(await store.listOps(), []);
});

test("a conflict blocks the character until the user resolves it", async () => {
  const store = createMemoryStore();
  await seedCharacter(store, "c1", 5);
  await queueOp(store, "c1", hp(18), "op-1");
  const api = scriptedApi({
    push: [
      {
        results: [
          {
            op_id: "op-1",
            status: "conflict",
            version: 8,
            conflicts: [{ path: "/combat/hp/current", server_value: 3 }]
          }
        ]
      }
    ]
  });
  const { engine, events } = makeEngine({ api, store });
  const first = await engine.sync();
  assert.equal(first.conflicts, 1);
  assert.equal(events[0].type, "conflict");
  assert.equal((await engine.getState()).conflicts[0].serverVersion, 8);

  const again = await engine.sync();
  assert.equal(again.pushed, 0);
  assert.equal(api.calls.push.length, 1);

  await engine.resolveConflict("c1", "mine");
  assert.deepEqual((await engine.getState()).conflicts, []);
  const merged = SHEET();
  merged.combat.hp.current = 3;
  merged.combat.initiative = 9;
  const api2 = scriptedApi({
    pull: [
      {
        items: [{ id: "c1", client_key: "c1", name: "c1", version: 8, schema_version: 1, data: merged, deleted: false }],
        next_cursor: 8,
        has_more: false
      }
    ],
    push: [{ results: [applied("op-1", 9)] }]
  });
  const second = makeEngine({ api: api2, store });
  const result = await second.engine.sync();
  assert.equal(result.pushed, 1);
  assert.equal(api2.calls.push[0].body.changes[0].base_version, 8);
  const record = await store.getCharacter("c1");
  assert.equal(record.baseVersion, 9);
  assert.equal(record.data.combat.initiative, 9);
  assert.equal(record.data.combat.hp.current, 18);
});

test("choosing the server value drops the local operations and replaces the data", async () => {
  const store = createMemoryStore();
  await seedCharacter(store, "c1", 5);
  await queueOp(store, "c1", hp(18), "op-1");
  await queueOp(store, "c1", hp(17), "op-2");
  const conflictApi = scriptedApi({
    push: [{ results: [{ op_id: "op-1", status: "conflict", version: 8, conflicts: [] }] }]
  });
  const { engine } = makeEngine({ api: conflictApi, store });
  await engine.sync();
  await engine.resolveConflict("c1", "theirs");
  assert.deepEqual(await store.listOps(), []);
  const serverData = SHEET();
  serverData.combat.hp.current = 3;
  const api2 = scriptedApi({
    pull: [
      {
        items: [{ id: "c1", client_key: "c1", name: "Server", version: 8, schema_version: 1, data: serverData, deleted: false }],
        next_cursor: 8,
        has_more: false
      }
    ]
  });
  const second = makeEngine({ api: api2, store });
  await second.engine.sync();
  const record = await store.getCharacter("c1");
  assert.equal(record.data.combat.hp.current, 3);
  assert.equal(record.name, "Server");
  assert.equal(record.baseVersion, 8);
  assert.equal(record.dirty, false);
  await assert.rejects(second.engine.resolveConflict("c1", "other"), TypeError);
  await assert.rejects(second.engine.resolveConflict("c1", "mine"), /no conflict/);
});

test("a rebased result triggers a pull before the next operation of that character", async () => {
  const store = createMemoryStore();
  await seedCharacter(store, "c1", 5);
  await queueOp(store, "c1", hp(18), "op-1");
  await queueOp(store, "c1", hp(15), "op-2");
  const serverData = SHEET();
  serverData.combat.initiative = 11;
  serverData.combat.hp.current = 18;
  const order = [];
  const api = {
    async post(_path, body) {
      order.push(`push:${body.changes[0].op_id}:${body.changes[0].base_version}`);
      return body.changes[0].op_id === "op-1"
        ? { results: [applied("op-1", 7, { rebased: true })] }
        : { results: [applied("op-2", 8)] };
    },
    async get(_path, options) {
      order.push(`pull:${options.query.cursor}`);
      if (order.filter((entry) => entry.startsWith("pull")).length === 2) {
        return {
          items: [{ id: "c1", client_key: "c1", name: "c1", version: 7, schema_version: 1, data: serverData, deleted: false }],
          next_cursor: 7,
          has_more: false
        };
      }
      return emptyPull(options.query.cursor);
    }
  };
  const { engine } = makeEngine({ api, store });
  const summary = await engine.sync();
  assert.equal(summary.pushed, 2);
  assert.deepEqual(order.filter((entry) => entry.startsWith("push")), ["push:op-1:5", "push:op-2:7"]);
  const pushIndexes = order.map((entry, index) => [entry, index]).filter(([entry]) => entry.startsWith("push"));
  const pullBetween = order.slice(pushIndexes[0][1] + 1, pushIndexes[1][1]).some((entry) => entry.startsWith("pull"));
  assert.equal(pullBetween, true);
  const record = await store.getCharacter("c1");
  assert.equal(record.data.combat.initiative, 11);
});

test("pull stores new characters, skips known versions and persists the cursor", async () => {
  const store = createMemoryStore();
  await seedCharacter(store, "known", 4);
  const known = { id: "known", client_key: "known", name: "k", version: 4, schema_version: 1, data: { profile: { id: "x" } }, deleted: false };
  const fresh = { id: "fresh", client_key: "fresh", name: "Fresh", version: 1, schema_version: 1, data: SHEET(), deleted: false };
  const api = scriptedApi({
    pull: [
      { items: [known, fresh], next_cursor: 50, has_more: true },
      { items: [], next_cursor: 60, has_more: false }
    ]
  });
  const { engine } = makeEngine({ api, store });
  const summary = await engine.sync();
  assert.equal(summary.pulled, 1);
  assert.deepEqual(api.calls.pull.slice(0, 2).map((q) => q.cursor), [0, 50]);
  assert.equal((await store.getCharacter("fresh")).name, "Fresh");
  assert.deepEqual((await store.getCharacter("known")).data, SHEET());
  assert.equal((await engine.getState()).cursor, 60);
});

test("a tombstone removes the local character together with its queued operations", async () => {
  const store = createMemoryStore();
  await seedCharacter(store, "c1", 5);
  await queueOp(store, "c1", hp(18), "op-1");
  const api = scriptedApi({
    pull: [
      { items: [{ id: "c1", client_key: "c1", name: "c1", version: 6, schema_version: 1, data: null, deleted: true }], next_cursor: 6, has_more: false }
    ]
  });
  const { engine } = makeEngine({ api, store });
  await engine.sync();
  assert.equal(await store.getCharacter("c1"), undefined);
  assert.deepEqual(await store.listOps(), []);
  assert.equal(api.calls.push.length, 0);
});

test("pending local operations are re-applied on top of newer server data", async () => {
  const store = createMemoryStore();
  await seedCharacter(store, "c1", 5);
  await queueOp(store, "c1", hp(18), "op-1");
  await queueOp(store, "c1", [{ op: "remove", path: "/missing/path" }], "op-bad");
  const serverData = SHEET();
  serverData.combat.initiative = 7;
  const api = scriptedApi({
    pull: [
      { items: [{ id: "c1", client_key: "c1", name: "c1", version: 9, schema_version: 1, data: serverData, deleted: false }], next_cursor: 9, has_more: false }
    ],
    push: [new ApiError({ status: 422, code: "validation_error", message: "stop" })]
  });
  const { engine } = makeEngine({ api, store });
  await engine.sync();
  const record = await store.getCharacter("c1");
  assert.equal(record.data.combat.initiative, 7);
  assert.equal(record.data.combat.hp.current, 18);
  assert.equal(record.baseVersion, 9);
  const state = await engine.getState();
  assert.equal(state.rejected.some((entry) => entry.error.code === "rebase_failed"), true);
});

test("a pull that does not advance the cursor cannot loop forever", async () => {
  const store = createMemoryStore();
  const api = scriptedApi({
    pull: [
      { items: [], next_cursor: 0, has_more: true },
      { items: [], next_cursor: 0, has_more: true }
    ]
  });
  const { engine } = makeEngine({ api, store });
  assert.equal((await engine.sync()).status, "ok");
  assert.equal(api.calls.pull.length, 2);
});

test("simultaneous sync calls share one run", async () => {
  const store = createMemoryStore();
  const api = scriptedApi();
  const { engine } = makeEngine({ api, store });
  const [first, second] = await Promise.all([engine.sync(), engine.sync()]);
  assert.equal(first, second);
  assert.equal(api.calls.pull.length, 2);
});

test("a character that was never uploaded is created first and its queued operations are dropped", async () => {
  const store = createMemoryStore();
  await store.putCharacter({ id: "new", clientKey: "new-key", name: "New", data: SHEET(), baseVersion: 0 });
  await queueOp(store, "new", hp(11), "op-new");
  const api = scriptedApi({ create: [{ id: "new", version: 1 }] });
  const { engine } = makeEngine({ api, store });
  const summary = await engine.sync();
  assert.equal(summary.uploaded, 1);
  assert.equal(api.calls.create.length, 1);
  assert.equal(api.calls.create[0].id, "new");
  assert.equal(api.calls.create[0].client_key, "new-key");
  assert.equal(api.calls.push.length, 0);
  const record = await store.getCharacter("new");
  assert.equal(record.baseVersion, 1);
  assert.equal(record.dirty, false);
  assert.deepEqual(await store.listOps(), []);
});

test("operations of a character that is not on the server yet are never pushed", async () => {
  const store = createMemoryStore();
  await store.putCharacter({ id: "new", name: "New", data: SHEET(), baseVersion: 0 });
  await queueOp(store, "new", hp(11), "op-new");
  await seedCharacter(store, "known", 3);
  await queueOp(store, "known", hp(5), "op-known");
  const api = scriptedApi({
    create: [new ApiError({ status: 409, code: "id_taken", message: "taken" })],
    push: [{ results: [applied("op-known", 4)] }]
  });
  const { engine } = makeEngine({ api, store });
  const summary = await engine.sync();
  assert.deepEqual(
    api.calls.push[0].body.changes.map((change) => change.op_id),
    ["op-known"]
  );
  assert.equal(summary.rejected, 1);
  const state = await engine.getState();
  assert.equal(state.rejected[0].characterId, "new");
  assert.equal(state.rejected[0].error.code, "id_taken");
  assert.equal((await store.listOps({ characterId: "new" })).length, 1);
});

test("a creation that fails on the network is retried and then reported as offline", async () => {
  const store = createMemoryStore();
  await store.putCharacter({ id: "new", name: "New", data: SHEET(), baseVersion: 0 });
  const api = scriptedApi({
    create: [new NetworkError(), new NetworkError(), new NetworkError(), new NetworkError()]
  });
  const { engine, sleeps } = makeEngine({ api, store, maxAttempts: 4 });
  const summary = await engine.sync();
  assert.equal(summary.status, "offline");
  assert.equal(api.calls.create.length, 4);
  assert.deepEqual(sleeps, [1000, 2000, 4000]);
});

const pulled = (id, version, extra = {}) => ({
  id,
  client_key: extra.client_key ?? id,
  name: id,
  version,
  change_seq: version,
  schema_version: 1,
  data: SHEET(),
  deleted: false,
  ...extra
});

const onePage = (items, next = 10) => ({ items, next_cursor: next, has_more: false });

test("W1b: a character pulled from the server is marked as a remote update", async () => {
  const api = scriptedApi({ pull: [onePage([pulled("s1", 3)])] });
  const { engine, store } = makeEngine({ api });
  await engine.sync();
  const record = await store.getCharacter("s1");
  assert.equal(record.baseVersion, 3);
  assert.deepEqual((await engine.getState()).remote, ["s1"]);
});

test("W1b: the echo of our own push is not a remote update", async () => {
  const store = createMemoryStore();
  await seedCharacter(store, "c1", 5);
  await queueOp(store, "c1", hp(18), "op-1");
  const api = scriptedApi({
    push: [{ results: [applied("op-1", 6)] }],
    pull: [emptyPull(0), onePage([pulled("c1", 6)], 6)]
  });
  const { engine } = makeEngine({ api, store });
  await engine.sync();
  assert.deepEqual((await engine.getState()).remote, []);
});

test("W1b: a remote change on top of pending local edits is rebased and marked", async () => {
  const store = createMemoryStore();
  await seedCharacter(store, "c1", 5);
  await queueOp(store, "c1", hp(18), "op-1");
  const remote = { ...SHEET(), combat: { hp: { current: 20, max: 20 }, initiative: 5 } };
  const api = scriptedApi({
    pull: [onePage([pulled("c1", 7, { data: remote })], 7)],
    push: [{ results: [applied("op-1", 8)] }]
  });
  const { engine } = makeEngine({ api, store });
  await engine.sync();
  const state = await engine.getState();
  assert.deepEqual(state.remote, ["c1"]);
  assert.deepEqual(state.diverged, []);
  assert.equal(api.calls.push[0].body.changes[0].base_version, 7);
});

test("W1b: a failed rebase marks the character as diverged and not as a remote update", async () => {
  const store = createMemoryStore();
  await seedCharacter(store, "c1", 5);
  await queueOp(store, "c1", hp(18), "op-1");
  const api = scriptedApi({
    pull: [onePage([pulled("c1", 7, { data: { profile: { id: "hero" } } })], 7)]
  });
  const { engine } = makeEngine({ api, store });
  const summary = await engine.sync();
  const state = await engine.getState();
  assert.equal(summary.rejected, 1);
  assert.deepEqual(state.remote, []);
  assert.deepEqual(state.diverged, [{ characterId: "c1", clientKey: "c1" }]);
});

test("W1b: a clean pull clears an earlier diverged mark", async () => {
  const store = createMemoryStore();
  await seedCharacter(store, "c1", 5);
  await store.setMeta("sync.diverged", [{ characterId: "c1", clientKey: "c1" }]);
  const api = scriptedApi({ pull: [onePage([pulled("c1", 7)], 7)] });
  const { engine } = makeEngine({ api, store });
  await engine.sync();
  const state = await engine.getState();
  assert.deepEqual(state.diverged, []);
  assert.deepEqual(state.remote, ["c1"]);
});

test("W1b: a server copy of a character that exists only locally becomes a blocked duplicate", async () => {
  const store = createMemoryStore();
  await store.putCharacter({
    id: "local-1",
    clientKey: "hero",
    name: "Hero",
    data: SHEET(),
    baseVersion: 0,
    dirty: true
  });
  const serverData = { ...SHEET(), notes: ["server"] };
  const api = scriptedApi({
    pull: [onePage([pulled("srv-1", 2, { client_key: "hero", data: serverData })], 2)]
  });
  const { engine } = makeEngine({ api, store });
  const summary = await engine.sync();
  const state = await engine.getState();
  assert.equal(summary.status, "ok");
  assert.equal((await store.listCharacters()).length, 1);
  assert.equal(api.calls.create.length, 0);
  assert.deepEqual(state.remote, []);
  assert.equal(state.duplicates.length, 1);
  assert.deepEqual(
    { ...state.duplicates[0], serverData: undefined },
    {
      characterId: "local-1",
      serverId: "srv-1",
      clientKey: "hero",
      serverVersion: 2,
      serverName: "srv-1",
      serverSchemaVersion: 1,
      serverData: undefined
    }
  );
  assert.deepEqual(state.duplicates[0].serverData, serverData);
  assert.deepEqual(await store.getMeta("sync.blocked", []), ["local-1"]);
});

test("W1b: a later pull of the same server copy refreshes the duplicate entry", async () => {
  const store = createMemoryStore();
  await store.putCharacter({ id: "local-1", clientKey: "hero", name: "Hero", data: SHEET(), baseVersion: 0 });
  const api = scriptedApi({
    pull: [
      onePage([pulled("srv-1", 2, { client_key: "hero" })], 2),
      onePage([pulled("srv-1", 3, { client_key: "hero" })], 3)
    ]
  });
  const { engine } = makeEngine({ api, store });
  await engine.sync();
  await engine.sync();
  const { duplicates } = await engine.getState();
  assert.equal(duplicates.length, 1);
  assert.equal(duplicates[0].serverVersion, 3);
});

async function seedBase(store, id, version, data = SHEET()) {
  await store.setMeta(`sync.base.${id}`, { version, data });
}

const withHp = (value) => {
  const sheet = SHEET();
  sheet.combat.hp.current = value;
  return sheet;
};

test("W3a: a critical field changed on both devices becomes a conflict and nothing is sent", async () => {
  const store = createMemoryStore();
  await seedCharacter(store, "c1", 5);
  await seedBase(store, "c1", 5);
  await queueOp(store, "c1", hp(18), "op-1");
  const api = scriptedApi({ pull: [onePage([pulled("c1", 6, { data: withHp(9) })], 6)] });
  const { engine, events } = makeEngine({ api, store });
  const summary = await engine.sync();
  const state = await engine.getState();
  assert.equal(summary.conflicts, 1);
  assert.equal(api.calls.push.length, 0);
  assert.equal(state.conflicts.length, 1);
  assert.equal(state.conflicts[0].serverVersion, 6);
  assert.deepEqual(state.conflicts[0].conflicts, [{ path: "/combat/hp/current", server_value: 9 }]);
  assert.equal(state.conflicts[0].serverData.combat.hp.current, 9);
  assert.deepEqual(state.remote, []);
  assert.deepEqual(await store.getMeta("sync.blocked", []), ["c1"]);
  const record = await store.getCharacter("c1");
  assert.equal(record.baseVersion, 5);
  assert.equal((await store.listOps({ characterId: "c1" })).length, 1);
  const event = events.find((entry) => entry.type === "conflict");
  assert.equal(event.characterId, "c1");
  assert.equal(Object.hasOwn(event, "serverData"), false);
});

test("W3a: without a base snapshot the pull is rebased silently as before", async () => {
  const store = createMemoryStore();
  await seedCharacter(store, "c1", 5);
  await queueOp(store, "c1", hp(18), "op-1");
  const api = scriptedApi({
    pull: [onePage([pulled("c1", 6, { data: withHp(9) })], 6)],
    push: [{ results: [applied("op-1", 7)] }]
  });
  const { engine } = makeEngine({ api, store });
  const summary = await engine.sync();
  assert.equal(summary.conflicts, 0);
  assert.equal(summary.pushed, 1);
  assert.equal((await store.getCharacter("c1")).baseVersion, 7);
});

test("W3a: a non-critical field changed on both devices is still rebased silently", async () => {
  const store = createMemoryStore();
  await seedCharacter(store, "c1", 5);
  await seedBase(store, "c1", 5);
  await queueOp(store, "c1", [{ op: "replace", path: "/combat/initiative", value: 4 }], "op-1");
  const remote = SHEET();
  remote.combat.initiative = 7;
  const api = scriptedApi({
    pull: [onePage([pulled("c1", 6, { data: remote })], 6)],
    push: [{ results: [applied("op-1", 7)] }]
  });
  const { engine } = makeEngine({ api, store });
  const summary = await engine.sync();
  assert.equal(summary.conflicts, 0);
  assert.equal(summary.pushed, 1);
});

test("W3a: a critical field with the same value on both devices is not a conflict", async () => {
  const store = createMemoryStore();
  await seedCharacter(store, "c1", 5);
  await seedBase(store, "c1", 5);
  await queueOp(store, "c1", hp(18), "op-1");
  const api = scriptedApi({
    pull: [onePage([pulled("c1", 6, { data: withHp(18) })], 6)],
    push: [{ results: [applied("op-1", 7)] }]
  });
  const { engine } = makeEngine({ api, store });
  const summary = await engine.sync();
  assert.equal(summary.conflicts, 0);
  assert.equal(summary.pushed, 1);
});

test("W3a: a change on only one side of a critical field is not a conflict", async () => {
  const store = createMemoryStore();
  await seedCharacter(store, "c1", 5);
  await seedBase(store, "c1", 5);
  await queueOp(store, "c1", [{ op: "replace", path: "/combat/initiative", value: 4 }], "op-1");
  const api = scriptedApi({
    pull: [onePage([pulled("c1", 6, { data: withHp(9) })], 6)],
    push: [{ results: [applied("op-1", 7)] }]
  });
  const { engine } = makeEngine({ api, store });
  assert.equal((await engine.sync()).conflicts, 0);
});

test("W3a: a stale character is rebased and never reported as a conflict", async () => {
  const store = createMemoryStore();
  await seedCharacter(store, "c1", 5);
  await seedBase(store, "c1", 5);
  await store.setMeta("sync.stale", ["c1"]);
  await queueOp(store, "c1", hp(18), "op-1");
  const api = scriptedApi({
    pull: [onePage([pulled("c1", 6, { data: withHp(9) })], 6)],
    push: [{ results: [applied("op-1", 7)] }]
  });
  const { engine } = makeEngine({ api, store });
  assert.equal((await engine.sync()).conflicts, 0);
});

test("W3a: a newer server version refreshes the conflict entry and keeps the character blocked", async () => {
  const store = createMemoryStore();
  await seedCharacter(store, "c1", 5);
  await seedBase(store, "c1", 5);
  await queueOp(store, "c1", hp(18), "op-1");
  const api = scriptedApi({
    pull: [
      onePage([pulled("c1", 6, { data: withHp(9) })], 6),
      onePage([pulled("c1", 7, { data: withHp(4) })], 7)
    ]
  });
  const { engine } = makeEngine({ api, store });
  await engine.sync();
  await engine.sync();
  const { conflicts } = await engine.getState();
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].serverVersion, 7);
  assert.deepEqual(conflicts[0].conflicts, [{ path: "/combat/hp/current", server_value: 4 }]);
});

test("W3a: a conflict that disappears on the server is cleared and the character is unblocked", async () => {
  const store = createMemoryStore();
  await seedCharacter(store, "c1", 5);
  await seedBase(store, "c1", 5);
  await queueOp(store, "c1", hp(18), "op-1");
  const api = scriptedApi({
    pull: [
      onePage([pulled("c1", 6, { data: withHp(9) })], 6),
      onePage([pulled("c1", 7, { data: SHEET() })], 7)
    ],
    push: [{ results: [applied("op-1", 8)] }]
  });
  const { engine } = makeEngine({ api, store });
  await engine.sync();
  const summary = await engine.sync();
  const state = await engine.getState();
  assert.equal(summary.pushed, 1);
  assert.deepEqual(state.conflicts, []);
  assert.deepEqual(await store.getMeta("sync.blocked", []), []);
});

test("W3a: the base snapshot follows uploads, pulls and accepted pushes", async () => {
  const store = createMemoryStore();
  await store.putCharacter({ id: "local", clientKey: "local", name: "L", data: SHEET(), baseVersion: 0 });
  await seedCharacter(store, "c1", 5);
  await seedBase(store, "c1", 5);
  await queueOp(store, "c1", hp(18), "op-1");
  const api = scriptedApi({
    create: [{ id: "local", version: 1 }],
    push: [{ results: [applied("op-1", 6)] }],
    pull: [onePage([pulled("fresh", 3)], 3)]
  });
  const { engine } = makeEngine({ api, store });
  await engine.sync();
  assert.deepEqual(await store.getMeta("sync.base.local"), { version: 1, data: SHEET() });
  assert.deepEqual(await store.getMeta("sync.base.fresh"), { version: 3, data: SHEET() });
  const base = await store.getMeta("sync.base.c1");
  assert.equal(base.version, 6);
  assert.equal(base.data.combat.hp.current, 18);
});

test("W3a: a rebased or replayed push result drops the base snapshot", async () => {
  const store = createMemoryStore();
  await seedCharacter(store, "c1", 5);
  await seedBase(store, "c1", 5);
  await queueOp(store, "c1", hp(18), "op-1");
  const api = scriptedApi({ push: [{ results: [applied("op-1", 6, { rebased: true })] }] });
  const { engine } = makeEngine({ api, store });
  await engine.sync();
  assert.equal(await store.getMeta("sync.base.c1"), null);
});

test("W3a: a tombstone drops the base snapshot", async () => {
  const store = createMemoryStore();
  await seedCharacter(store, "c1", 5);
  await seedBase(store, "c1", 5);
  const api = scriptedApi({
    pull: [onePage([{ id: "c1", client_key: "c1", version: 6, data: null, deleted: true }], 6)]
  });
  const { engine } = makeEngine({ api, store });
  await engine.sync();
  assert.equal(await store.getMeta("sync.base.c1"), null);
});

test("W3a: the engine lists decisions and resolves a client conflict through resolve", async () => {
  const store = createMemoryStore();
  await seedCharacter(store, "c1", 5);
  await seedBase(store, "c1", 5);
  await queueOp(store, "c1", hp(18), "op-1");
  const api = scriptedApi({
    pull: [onePage([pulled("c1", 6, { data: withHp(9) })], 6)],
    push: [{ results: [applied("op-1", 7)] }]
  });
  const { engine } = makeEngine({ api, store });
  await engine.sync();
  const [decision] = await engine.getDecisions();
  assert.equal(decision.kind, "conflict");
  assert.equal(decision.characterId, "c1");
  assert.deepEqual(decision.fields, [{ path: "/combat/hp/current", local: 18, server: 9 }]);
  assert.deepEqual(await engine.resolve("c1", "mine"), { kind: "conflict", choice: "mine" });
  const summary = await engine.sync();
  assert.equal(summary.pushed, 1);
  assert.equal(api.calls.push[0].body.changes[0].base_version, 6);
  assert.deepEqual(await engine.getDecisions(), []);
});

test("W3a: resolve validates the choice and rejects characters without a decision", async () => {
  const { engine } = makeEngine({ api: scriptedApi() });
  await assert.rejects(() => engine.resolve("c1", "both"), TypeError);
  await assert.rejects(() => engine.resolve("c1", "mine"), /no decision/);
});

test("W3a: a conflict reported by the server is listed and resolved through the old path", async () => {
  const store = createMemoryStore();
  await seedCharacter(store, "c1", 5);
  await queueOp(store, "c1", hp(18), "op-1");
  const api = scriptedApi({
    push: [{ results: [{ op_id: "op-1", status: "conflict", version: 6, conflicts: [{ path: "/combat/hp/current", server_value: 9 }] }] }]
  });
  const { engine } = makeEngine({ api, store });
  await engine.sync();
  const [decision] = await engine.getDecisions();
  assert.equal(decision.kind, "conflict");
  assert.deepEqual(decision.fields, [{ path: "/combat/hp/current", local: 18, server: 9 }]);
  assert.deepEqual(await engine.resolve("c1", "theirs"), { kind: "conflict", choice: "theirs" });
  assert.deepEqual((await engine.getState()).conflicts, []);
  assert.deepEqual(await store.listOps({ characterId: "c1" }), []);
});
