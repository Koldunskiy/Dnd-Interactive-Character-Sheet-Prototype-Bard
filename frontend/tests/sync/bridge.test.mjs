import test from "node:test";
import assert from "node:assert/strict";
import { createTokenStore } from "../../scripts/api/token-store.js";
import { SYNC_DELAY_MS, createSyncBridge, startSync } from "../../scripts/sync/bridge.js";
import { createMemoryStore } from "../helpers/memory-store.mjs";

globalThis.fetch = async () => {
  throw new Error("unexpected network access");
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const OK = { ok: true };
const OPEN = { kind: "session-open", persistenceResult: OK };
const CHANGE = { kind: "change", persistenceResult: OK };

const sheet = () => ({
  schemaVersion: 1,
  profile: { id: "sara-velaris", name: "Sara", level: 3 },
  combat: { hp: { current: 20, max: 20 } },
  ui: { tab: "sheet" }
});

const withHp = (value) => ({ ...sheet(), combat: { hp: { current: value, max: 20 } } });
const hpPatch = (value) => [{ op: "replace", path: "/combat/hp/current", value }];

test("the first state of a character creates a local record that is not on the server yet", async () => {
  const store = createMemoryStore();
  let queued = 0;
  const bridge = createSyncBridge({
    store,
    onQueued: () => {
      queued += 1;
    }
  });
  await bridge.handle(sheet(), OPEN);
  const records = await store.listCharacters();
  assert.equal(records.length, 1);
  const [record] = records;
  assert.match(record.id, UUID_RE);
  assert.equal(record.clientKey, "sara-velaris");
  assert.equal(record.name, "Sara");
  assert.equal(record.schemaVersion, 1);
  assert.equal(record.baseVersion, 0);
  assert.equal(record.dirty, true);
  assert.equal(Object.hasOwn(record.data, "ui"), false);
  assert.deepEqual(await store.listOps(), []);
  assert.equal(queued, 1);
});

test("a missing or legacy schema version is sent as 1", async () => {
  const store = createMemoryStore();
  const bridge = createSyncBridge({ store });
  const legacy = { ...sheet(), schemaVersion: null };
  await bridge.handle(legacy, OPEN);
  const [record] = await store.listCharacters();
  assert.equal(record.schemaVersion, 1);
});

test("a change before the first upload updates the record data and queues one operation", async () => {
  const store = createMemoryStore();
  let queued = 0;
  const bridge = createSyncBridge({
    store,
    onQueued: () => {
      queued += 1;
    }
  });
  await bridge.handle(sheet(), OPEN);
  await bridge.handle(withHp(15), CHANGE);
  const [record] = await store.listCharacters();
  const ops = await store.listOps();
  assert.equal(ops.length, 1);
  assert.deepEqual(ops[0].patch, hpPatch(15));
  assert.equal(ops[0].characterId, record.id);
  assert.equal(ops[0].baseVersion, 0);
  assert.equal(record.data.combat.hp.current, 15);
  assert.equal(record.dirty, true);
  assert.equal(queued, 2);
});

test("a change after an upload queues a patch and keeps the stored server data", async () => {
  const store = createMemoryStore();
  const bridge = createSyncBridge({ store });
  await bridge.handle(sheet(), OPEN);
  const [created] = await store.listCharacters();
  const pulled = { ...created.data, combat: { hp: { current: 9, max: 20 } } };
  await store.putCharacter({ ...created, baseVersion: 5, dirty: false, data: pulled });
  await bridge.handle(withHp(15), CHANGE);
  const record = await store.getCharacter(created.id);
  const [op] = await store.listOps();
  assert.equal(op.baseVersion, 5);
  assert.deepEqual(op.patch, hpPatch(15));
  assert.equal(record.data.combat.hp.current, 9);
  assert.equal(record.baseVersion, 5);
  assert.equal(record.dirty, true);
});

test("a state that failed to persist is ignored and the next saved state carries the whole change", async () => {
  const store = createMemoryStore();
  const bridge = createSyncBridge({ store });
  await bridge.handle(sheet(), OPEN);
  await bridge.handle(withHp(15), { kind: "change", persistenceResult: { ok: false } });
  assert.deepEqual(await store.listOps(), []);
  await bridge.handle(withHp(12), { kind: "persistence-retry", persistenceResult: OK });
  const ops = await store.listOps();
  assert.equal(ops.length, 1);
  assert.deepEqual(ops[0].patch, hpPatch(12));
});

test("a failed first save creates nothing", async () => {
  const store = createMemoryStore();
  const bridge = createSyncBridge({ store });
  await bridge.handle(sheet(), { kind: "change", persistenceResult: { ok: false } });
  assert.deepEqual(await store.listCharacters(), []);
});

test("an unchanged state and a ui-only change queue nothing", async () => {
  const store = createMemoryStore();
  let queued = 0;
  const bridge = createSyncBridge({
    store,
    onQueued: () => {
      queued += 1;
    }
  });
  await bridge.handle(sheet(), OPEN);
  await bridge.handle(sheet(), CHANGE);
  await bridge.handle({ ...sheet(), ui: { tab: "melee" } }, CHANGE);
  assert.deepEqual(await store.listOps(), []);
  assert.equal(queued, 1);
});

test("states without a character id are ignored", async () => {
  const store = createMemoryStore();
  const bridge = createSyncBridge({ store });
  await bridge.handle(null, OPEN);
  await bridge.handle({ profile: {} }, OPEN);
  await bridge.handle({ profile: { id: "" } }, OPEN);
  assert.deepEqual(await store.listCharacters(), []);
});

test("errors never escape the handler and do not block later states", async () => {
  const errors = [];
  const base = createMemoryStore();
  let failNext = true;
  const flaky = {
    ...base,
    async listCharacters() {
      if (failNext) {
        failNext = false;
        throw new Error("idb down");
      }
      return base.listCharacters();
    }
  };
  const bridge = createSyncBridge({ store: flaky, onError: (error) => errors.push(error) });
  await bridge.handle(sheet(), OPEN);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].message, "idb down");
  await bridge.handle(sheet(), OPEN);
  assert.equal((await base.listCharacters()).length, 1);
  const unclonable = { ...sheet(), callback() {} };
  await bridge.handle(unclonable, CHANGE);
  assert.equal(errors.length, 2);
});

test("states are snapshotted at call time and applied in order per character", async () => {
  const store = createMemoryStore();
  const bridge = createSyncBridge({ store });
  await bridge.handle(sheet(), OPEN);
  const first = withHp(18);
  const second = withHp(15);
  bridge.handle(first, CHANGE);
  bridge.handle(second, CHANGE);
  first.combat.hp.current = 1;
  await bridge.idle();
  const ops = await store.listOps();
  assert.deepEqual(
    ops.map((op) => op.patch[0].value),
    [18, 15]
  );
});

test("sync does nothing when it is explicitly disabled", async () => {
  let touched = 0;
  const result = await startSync({
    enabled: false,
    hostname: "127.0.0.1",
    subscribeToState() {
      touched += 1;
    },
    openStore: async () => {
      touched += 1;
    }
  });
  assert.deepEqual(result, { status: "disabled", reason: "flag-off" });
  assert.equal(touched, 0);
});

function harness(overrides = {}) {
  const calls = { subscribe: 0, unsubscribe: 0, open: 0, fetch: [], errors: [], listener: null };
  const timers = [];
  const store = createMemoryStore();
  const tokenStore = createTokenStore();
  const reply = (url) => {
    const body = url.includes("/sync/pull")
      ? { items: [], next_cursor: 0, has_more: false }
      : { id: "server-id", version: 1 };
    return { ok: true, status: 200, headers: { get: () => null }, text: async () => JSON.stringify(body) };
  };
  const options = {
    enabled: true,
    hostname: "127.0.0.1",
    subscribeToState(listener) {
      calls.subscribe += 1;
      calls.listener = listener;
      return () => {
        calls.unsubscribe += 1;
      };
    },
    openStore: async () => {
      calls.open += 1;
      return store;
    },
    tokenStore,
    fetchImpl: async (url, init) => {
      calls.fetch.push({
        url,
        method: init.method,
        headers: init.headers,
        body: init.body === undefined ? null : JSON.parse(init.body)
      });
      return reply(url);
    },
    setTimer: (fn, ms) => {
      timers.push({ fn, ms, cleared: false });
      return timers.length;
    },
    clearTimer: (id) => {
      timers[id - 1].cleared = true;
    },
    onError: (error) => calls.errors.push(error),
    ...overrides
  };
  return { options, calls, timers, store, tokenStore };
}

test("a host without an API URL keeps the app offline", async () => {
  const { options, calls } = harness({ hostname: "example.com" });
  assert.deepEqual(await startSync(options), { status: "disabled", reason: "no-api-url" });
  assert.equal(calls.open, 0);
  assert.equal(calls.subscribe, 0);
});

test("a missing hostname keeps the app offline", async () => {
  const { options, calls } = harness({ hostname: undefined });
  assert.deepEqual(await startSync(options), { status: "disabled", reason: "no-hostname" });
  assert.equal(calls.open, 0);
});

test("subscribeToState is required when sync is enabled", async () => {
  await assert.rejects(startSync({ enabled: true, hostname: "127.0.0.1" }), TypeError);
});

test("without an access token state events are mirrored but no sync is scheduled", async () => {
  const { options, calls, timers, store } = harness();
  const running = await startSync(options);
  assert.equal(running.status, "running");
  calls.listener(sheet(), OPEN);
  await running.bridge.idle();
  assert.equal((await store.listCharacters()).length, 1);
  assert.equal(timers.length, 0);
  assert.deepEqual(calls.fetch, []);
});

test("a running bridge uploads the new character once authenticated and debounces the timer", async () => {
  const { options, calls, timers, tokenStore } = harness();
  const running = await startSync(options);
  tokenStore.setAccessToken("token-1");
  calls.listener(sheet(), OPEN);
  await running.bridge.idle();
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, SYNC_DELAY_MS);
  calls.listener(withHp(15), CHANGE);
  await running.bridge.idle();
  assert.equal(timers.length, 1);

  timers[0].fn();
  await running.engine.sync();
  const requests = calls.fetch.map((call) => `${call.method} ${new URL(call.url).pathname}`);
  assert.deepEqual(requests, [
    "GET /api/v1/sync/pull",
    "POST /api/v1/characters",
    "GET /api/v1/sync/pull"
  ]);
  const create = calls.fetch[1];
  assert.equal(create.headers.Authorization, "Bearer token-1");
  assert.equal(create.body.client_key, "sara-velaris");
  assert.match(create.body.id, UUID_RE);
  assert.equal(create.body.data.combat.hp.current, 15);
  assert.equal(Object.hasOwn(create.body.data, "ui"), false);
  assert.deepEqual(calls.errors, []);
});

test("stop unsubscribes and cancels a pending sync", async () => {
  const { options, calls, timers, tokenStore } = harness();
  const running = await startSync(options);
  tokenStore.setAccessToken("token-1");
  calls.listener(sheet(), OPEN);
  await running.bridge.idle();
  running.stop();
  assert.equal(calls.unsubscribe, 1);
  assert.equal(timers[0].cleared, true);
});

const REMOTE = { kind: "remote-apply", persistenceResult: OK };

test("W1b: a remote-apply state moves the baseline and queues nothing", async () => {
  const store = createMemoryStore();
  let queued = 0;
  const bridge = createSyncBridge({
    store,
    onQueued: () => {
      queued += 1;
    }
  });
  await bridge.handle(sheet(), OPEN);
  queued = 0;
  await bridge.handle(withHp(7), REMOTE);
  assert.deepEqual(await store.listOps(), []);
  assert.equal(queued, 0);
  await bridge.handle(withHp(7), CHANGE);
  assert.deepEqual(await store.listOps(), []);
  await bridge.handle(withHp(5), CHANGE);
  const ops = await store.listOps();
  assert.equal(ops.length, 1);
  assert.deepEqual(ops[0].patch, hpPatch(5));
});

test("W1b: a remote-apply state is adopted even when it could not be saved", async () => {
  const store = createMemoryStore();
  const bridge = createSyncBridge({ store });
  await bridge.handle(sheet(), OPEN);
  await bridge.handle(withHp(7), { kind: "remote-apply", persistenceResult: { ok: false } });
  await bridge.handle(withHp(7), CHANGE);
  assert.deepEqual(await store.listOps(), []);
});
