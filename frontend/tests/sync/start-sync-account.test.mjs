import test from "node:test";
import assert from "node:assert/strict";
import { createTokenStore } from "../../scripts/api/token-store.js";
import { ACCOUNT_USERNAME_META } from "../../scripts/sync/account.js";
import { SYNC_DELAY_MS, startSync } from "../../scripts/sync/bridge.js";
import { createMemoryStore } from "../helpers/memory-store.mjs";

globalThis.fetch = async () => {
  throw new Error("unexpected network access");
};

const OPEN = { kind: "session-open", persistenceResult: { ok: true } };
const PASSWORD = "secret-pass-123";

const sheet = () => ({
  schemaVersion: 1,
  profile: { id: "sara-velaris", name: "Sara", level: 3 },
  combat: { hp: { current: 20, max: 20 } },
  ui: { tab: "sheet" }
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const reply = (status, body) => new Response(JSON.stringify(body), { status });
const requests = (calls) =>
  calls.fetch.map((call) => `${call.method} ${new URL(call.url).pathname.replace("/api/v1", "")}`);

function harness(overrides = {}) {
  const calls = { fetch: [], errors: [], confirm: [], unsubscribed: 0, listener: null, queue: [] };
  const timers = [];
  const store = overrides.store ?? createMemoryStore();
  const tokenStore = createTokenStore();
  const respond = (url) => {
    if (calls.queue.length > 0) return calls.queue.shift();
    if (url.endsWith("/auth/login") || url.endsWith("/auth/refresh")) {
      return reply(200, { access_token: "token-1", expires_in: 900 });
    }
    if (url.includes("/sync/pull")) {
      return reply(200, { items: [], next_cursor: 0, has_more: false });
    }
    return reply(200, { id: "server-id", version: 1 });
  };
  const options = {
    enabled: true,
    hostname: "127.0.0.1",
    subscribeToState(listener) {
      calls.listener = listener;
      return () => {
        calls.unsubscribed += 1;
      };
    },
    openStore: async () => store,
    tokenStore,
    fetchImpl: async (url, init) => {
      calls.fetch.push({
        url,
        method: init.method,
        headers: init.headers,
        body: init.body === undefined ? null : JSON.parse(init.body)
      });
      return respond(url);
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

test("a fresh install exposes a signed-out account and makes no request", async () => {
  const { options, calls } = harness();
  const running = await startSync(options);
  await flush();
  assert.equal(running.status, "running");
  assert.equal(running.account.getState().status, "signed-out");
  assert.deepEqual(calls.fetch, []);
  assert.deepEqual(calls.errors, []);
});

test("a remembered user is restored through refresh and a sync is scheduled", async () => {
  const { options, calls, timers, store, tokenStore } = harness();
  await store.setMeta(ACCOUNT_USERNAME_META, "daniel");
  const running = await startSync(options);
  await flush();
  assert.deepEqual(requests(calls), ["POST /auth/refresh"]);
  assert.equal(running.account.getState().status, "signed-in");
  assert.equal(tokenStore.getAccessToken(), "token-1");
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, SYNC_DELAY_MS);
  timers[0].fn();
  await running.engine.sync();
  assert.deepEqual(requests(calls), [
    "POST /auth/refresh",
    "GET /sync/pull",
    "GET /sync/pull"
  ]);
  assert.deepEqual(calls.errors, []);
});

test("restoreSession false skips the refresh", async () => {
  const { options, calls, store } = harness({ restoreSession: false });
  await store.setMeta(ACCOUNT_USERNAME_META, "daniel");
  const running = await startSync(options);
  await flush();
  assert.deepEqual(calls.fetch, []);
  assert.equal(running.account.getState().status, "signed-out");
});

test("signing in schedules a sync that uploads the queued character", async () => {
  const { options, calls, timers } = harness();
  const running = await startSync(options);
  calls.listener(sheet(), OPEN);
  await running.bridge.idle();
  assert.equal(timers.length, 0);
  const result = await running.account.login({ username: "daniel", password: PASSWORD });
  assert.equal(result.ok, true);
  assert.equal(timers.length, 1);
  timers[0].fn();
  await running.engine.sync();
  assert.deepEqual(requests(calls), [
    "POST /auth/login",
    "GET /sync/pull",
    "POST /characters",
    "GET /sync/pull"
  ]);
  const create = calls.fetch[2];
  assert.equal(create.headers.Authorization, "Bearer token-1");
  assert.equal(create.body.client_key, "sara-velaris");
  assert.equal(Object.hasOwn(create.body.data, "ui"), false);
  assert.deepEqual(calls.errors, []);
});

test("an auth loss from the api client expires the account session", async () => {
  const { options, calls } = harness();
  const running = await startSync(options);
  await running.account.login({ username: "daniel", password: PASSWORD });
  calls.queue.push(
    reply(401, { error: { code: "unauthorized", message: "x" } }),
    reply(401, { error: { code: "unauthorized", message: "x" } })
  );
  await assert.rejects(running.api.get("/characters"));
  assert.equal(running.account.getState().status, "session-expired");
});

test("the user switch confirmation is passed to the account controller", async () => {
  const { options, calls, store } = harness({
    confirmUserSwitch: async (info) => {
      calls.confirm.push(info);
      return false;
    }
  });
  await store.setMeta(ACCOUNT_USERNAME_META, "daniel");
  const running = await startSync({ ...options, restoreSession: false });
  const result = await running.account.login({ username: "other", password: PASSWORD });
  assert.deepEqual(result, { ok: false, code: "switch-declined" });
  assert.deepEqual(calls.confirm, [{ from: "daniel", to: "other", pending: 0 }]);
  assert.deepEqual(calls.fetch, []);
});

test("stop also removes the account subscription", async () => {
  const { options, calls, timers } = harness();
  const running = await startSync(options);
  running.stop();
  assert.equal(calls.unsubscribed, 1);
  await running.account.login({ username: "daniel", password: PASSWORD });
  assert.equal(timers.length, 0);
});

test("signing out cancels a pending sync", async () => {
  const { options, timers } = harness();
  const running = await startSync(options);
  await running.account.login({ username: "daniel", password: PASSWORD });
  assert.equal(timers.length, 1);
  assert.equal(timers[0].cleared, false);
  await running.account.logout();
  assert.equal(timers[0].cleared, true);
});

test("a sync timer that fires without a token makes no request", async () => {
  const { options, calls, timers, tokenStore } = harness();
  const running = await startSync(options);
  await running.account.login({ username: "daniel", password: PASSWORD });
  assert.equal(timers.length, 1);
  tokenStore.clear();
  timers[0].fn();
  await flush();
  assert.deepEqual(requests(calls), ["POST /auth/login"]);
  assert.deepEqual(calls.errors, []);
});

test("an expired session cancels a pending sync and signing in again schedules a new one", async () => {
  const { options, calls, timers } = harness();
  const running = await startSync(options);
  await running.account.login({ username: "daniel", password: PASSWORD });
  assert.equal(timers.length, 1);
  running.account.handleAuthLost();
  assert.equal(timers[0].cleared, true);
  await running.account.login({ username: "daniel", password: PASSWORD });
  assert.equal(timers.length, 2);
  assert.equal(timers[1].cleared, false);
  assert.deepEqual(requests(calls), ["POST /auth/login", "POST /auth/login"]);
});

const savedSheets = () => ({
  sheets: ["aurelia", "edvin-kholt"].map((id) => ({
    id,
    state: { ...sheet(), profile: { id, name: id, level: 3 } }
  })),
  skipped: []
});

const createRequests = (calls) =>
  calls.fetch
    .filter((call) => call.method === "POST" && call.url.endsWith("/characters"))
    .map((call) => call.body.client_key)
    .sort();

test("W3b: saved sheets that were never opened are uploaded after signing in", async () => {
  let listed = 0;
  const { options, calls, timers } = harness({
    listSheets: async () => {
      listed += 1;
      return savedSheets();
    }
  });
  const running = await startSync(options);
  await running.account.login({ username: "daniel", password: PASSWORD });
  timers[0].fn();
  await running.engine.sync();
  assert.deepEqual(requests(calls), [
    "POST /auth/login",
    "GET /sync/pull",
    "POST /characters",
    "POST /characters",
    "GET /sync/pull"
  ]);
  assert.deepEqual(createRequests(calls), ["aurelia", "edvin-kholt"]);
  assert.equal(listed, 1);
  assert.deepEqual(calls.errors, []);
});

test("W3b: the saved sheets are listed once per launch", async () => {
  let listed = 0;
  const { options, timers } = harness({
    listSheets: async () => {
      listed += 1;
      return savedSheets();
    }
  });
  const running = await startSync(options);
  await running.account.login({ username: "daniel", password: PASSWORD });
  timers[0].fn();
  await running.engine.sync();
  await running.engine.sync();
  assert.equal(listed, 1);
});

test("W3b: signing in as another user does not import the sheets of this device", async () => {
  let listed = 0;
  const { options, calls, timers, store } = harness({
    confirmUserSwitch: async () => true,
    restoreSession: false,
    listSheets: async () => {
      listed += 1;
      return savedSheets();
    }
  });
  await store.setMeta(ACCOUNT_USERNAME_META, "daniel");
  const running = await startSync(options);
  const result = await running.account.login({ username: "other", password: PASSWORD });
  assert.equal(result.switched, true);
  timers[0].fn();
  await running.engine.sync();
  assert.equal(listed, 0);
  assert.deepEqual(createRequests(calls), []);
  assert.deepEqual(calls.errors, []);
});

test("W3b: a failing listing is reported and the sync still runs and retries the import", async () => {
  let listed = 0;
  const { options, calls, timers } = harness({
    listSheets: async () => {
      listed += 1;
      throw new Error("listing failed");
    }
  });
  const running = await startSync(options);
  await running.account.login({ username: "daniel", password: PASSWORD });
  timers[0].fn();
  await running.engine.sync();
  assert.deepEqual(requests(calls), ["POST /auth/login", "GET /sync/pull", "GET /sync/pull"]);
  assert.equal(calls.errors.length, 1);
  assert.equal(calls.errors[0].message, "listing failed");
  await running.engine.sync();
  assert.equal(listed, 2);
  assert.equal(calls.errors.length, 2);
});

function wakeBinder() {
  const state = { onWake: null, unbound: 0 };
  const bindWake = ({ onWake }) => {
    state.onWake = onWake;
    return () => {
      state.unbound += 1;
    };
  };
  return { state, bindWake };
}

test("W3c: a wake event after signing in plans one more sync that pulls", async () => {
  const { state, bindWake } = wakeBinder();
  const { options, calls, timers } = harness({ bindWake });
  const running = await startSync(options);
  await running.account.login({ username: "daniel", password: PASSWORD });
  assert.equal(typeof state.onWake, "function");
  assert.equal(timers.length, 1);
  timers[0].fn();
  await running.engine.sync();
  state.onWake("online");
  assert.equal(timers.length, 2);
  assert.equal(timers[1].ms, SYNC_DELAY_MS);
  assert.deepEqual(requests(calls), [
    "POST /auth/login",
    "GET /sync/pull",
    "GET /sync/pull"
  ]);
  timers[1].fn();
  await running.engine.sync();
  assert.deepEqual(requests(calls), [
    "POST /auth/login",
    "GET /sync/pull",
    "GET /sync/pull",
    "GET /sync/pull",
    "GET /sync/pull"
  ]);
  assert.deepEqual(calls.errors, []);
});

test("W3c: wake events while a sync is already planned add no second timer", async () => {
  const { state, bindWake } = wakeBinder();
  const { options, timers } = harness({ bindWake });
  const running = await startSync(options);
  await running.account.login({ username: "daniel", password: PASSWORD });
  assert.equal(timers.length, 1);
  state.onWake("visible");
  state.onWake("online");
  assert.equal(timers.length, 1);
});

test("W3c: a wake event without a token plans nothing", async () => {
  const { state, bindWake } = wakeBinder();
  const { options, calls, timers } = harness({ bindWake });
  await startSync(options);
  state.onWake("online");
  state.onWake("visible");
  assert.equal(timers.length, 0);
  assert.deepEqual(calls.fetch, []);
});

test("W3c: a wake event after the session is lost plans nothing", async () => {
  const { state, bindWake } = wakeBinder();
  const { options, timers, tokenStore } = harness({ bindWake });
  const running = await startSync(options);
  await running.account.login({ username: "daniel", password: PASSWORD });
  assert.equal(timers.length, 1);
  tokenStore.clear();
  running.account.handleAuthLost();
  assert.equal(timers[0].cleared, true);
  state.onWake("online");
  assert.equal(timers.length, 1);
});

test("W3c: stop removes the wake handlers", async () => {
  const { state, bindWake } = wakeBinder();
  const { options } = harness({ bindWake });
  const running = await startSync(options);
  assert.equal(state.unbound, 0);
  running.stop();
  assert.equal(state.unbound, 1);
});
