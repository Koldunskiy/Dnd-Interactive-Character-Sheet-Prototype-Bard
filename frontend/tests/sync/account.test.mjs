import test from "node:test";
import assert from "node:assert/strict";
import { createApiClient } from "../../scripts/api/client.js";
import { createTokenStore } from "../../scripts/api/token-store.js";
import {
  ACCOUNT_USERNAME_META,
  DEVICE_ID_META,
  createAccountController,
  validateLogin,
  validateRegistration
} from "../../scripts/sync/account.js";
import { getOrCreateDeviceId } from "../../scripts/sync/engine.js";
import { createMemoryStore } from "../helpers/memory-store.mjs";

globalThis.fetch = async () => {
  throw new Error("unexpected network access");
};

const BASE = "http://api.test/api/v1";
const PASSWORD = "secret-pass-123";

const json = (status, body) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" }
  });
const tokens = (access = "token-xyz-9") => json(200, { access_token: access, expires_in: 900 });
const failure = (status, code) => json(status, { error: { code, message: "x" } });
const paths = (calls) => calls.map((call) => `${call.init.method} ${call.url.replace(BASE, "")}`);

function scripted(responders) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const next = responders.shift();
    if (!next) throw new Error(`unexpected request: ${init.method} ${url}`);
    if (next instanceof Error) throw next;
    return typeof next === "function" ? next(url, init) : next;
  };
  return { calls, fetchImpl };
}

function harness(responders = [], options = {}) {
  const store = options.store ?? createMemoryStore();
  const tokenStore = createTokenStore();
  const script = scripted(responders);
  let controller = null;
  const api = createApiClient({
    baseUrl: BASE,
    tokenStore,
    fetchImpl: script.fetchImpl,
    randomId: () => "req-1",
    onAuthLost: () => controller?.handleAuthLost()
  });
  controller = createAccountController({
    api,
    tokenStore,
    store,
    confirmUserSwitch: options.confirmUserSwitch
  });
  return { controller, store, tokenStore, api, calls: script.calls };
}

async function seedSyncData(store) {
  const base = { id: "c1", clientKey: "sara-velaris", name: "A", data: { hp: 1 }, baseVersion: 2 };
  await store.putCharacter(base);
  await store.commitLocalChange(
    { ...base, data: { hp: 2 } },
    { characterId: "c1", baseVersion: 2, patch: [{ op: "replace", path: "/hp", value: 2 }] }
  );
  await store.setMeta("sync.cursor", 5);
  await getOrCreateDeviceId(store, () => "dev-1");
}

test("login validation only requires both fields", () => {
  assert.deepEqual(validateLogin({ username: "  ", password: "x" }), {
    ok: false,
    field: "username",
    code: "username_required"
  });
  assert.deepEqual(validateLogin(null), {
    ok: false,
    field: "username",
    code: "username_required"
  });
  assert.deepEqual(validateLogin({ username: "daniel", password: "" }), {
    ok: false,
    field: "password",
    code: "password_required"
  });
  assert.deepEqual(validateLogin({ username: " daniel ", password: "x" }), { ok: true });
});

test("registration validation follows the server contract", () => {
  const ok = { username: "daniel_01", password: "1234567890" };
  assert.deepEqual(validateRegistration(ok), { ok: true });
  for (const username of ["ab", "a".repeat(33), "bad name", "daniel!"]) {
    assert.equal(validateRegistration({ ...ok, username }).code, "username_invalid");
  }
  assert.equal(validateRegistration({ ...ok, password: "123456789" }).code, "password_too_short");
  assert.equal(validateRegistration({ ...ok, password: "x".repeat(128) }).ok, true);
  assert.equal(validateRegistration({ ...ok, password: "x".repeat(129) }).code, "password_too_long");
  assert.equal(validateRegistration({ ...ok, password: "\u{1F600}".repeat(10) }).ok, true);
  assert.equal(validateRegistration({ ...ok, password: undefined }).code, "password_too_short");
});

test("the controller requires its dependencies", () => {
  assert.throws(() => createAccountController({}), TypeError);
});

test("login stores the session, remembers the username and notifies listeners", async () => {
  const { controller, store, tokenStore, calls } = harness([tokens()]);
  const seen = [];
  controller.subscribe((state) => seen.push(`${state.status}:${state.busy}`));
  const result = await controller.login({ username: " daniel ", password: PASSWORD });
  assert.deepEqual(result, { ok: true, switched: false });
  assert.equal(tokenStore.getAccessToken(), "token-xyz-9");
  assert.equal(await store.getMeta(ACCOUNT_USERNAME_META), "daniel");
  assert.deepEqual(controller.getState(), {
    status: "signed-in",
    username: "daniel",
    busy: false,
    error: null
  });
  assert.deepEqual(seen, ["signed-out:true", "signed-in:false"]);
  assert.deepEqual(paths(calls), ["POST /auth/login"]);
  assert.deepEqual(JSON.parse(calls[0].init.body), { username: "daniel", password: PASSWORD });
});

test("secrets never appear in the controller state or in request URLs", async () => {
  const { controller, calls } = harness([tokens()]);
  await controller.login({ username: "daniel", password: PASSWORD });
  const serialized = JSON.stringify(controller.getState());
  assert.equal(serialized.includes(PASSWORD), false);
  assert.equal(serialized.includes("token-xyz-9"), false);
  assert.equal(
    calls.every((call) => !call.url.includes(PASSWORD) && !call.url.includes("token-xyz-9")),
    true
  );
});

test("a rejected login leaves the controller signed out and stores nothing", async () => {
  const { controller, store, tokenStore } = harness([failure(401, "invalid_credentials")]);
  const result = await controller.login({ username: "daniel", password: "wrong" });
  assert.deepEqual(result, { ok: false, code: "invalid_credentials" });
  assert.deepEqual(controller.getState(), {
    status: "signed-out",
    username: null,
    busy: false,
    error: "invalid_credentials"
  });
  assert.equal(tokenStore.getAccessToken(), null);
  assert.equal(await store.getMeta(ACCOUNT_USERNAME_META), null);
});

test("rate limits and network failures are reported by code", async () => {
  const limited = harness([failure(429, "rate_limited")]);
  assert.deepEqual(await limited.controller.login({ username: "daniel", password: "x" }), {
    ok: false,
    code: "rate_limited"
  });
  const offline = harness([new TypeError("fetch failed")]);
  assert.deepEqual(await offline.controller.login({ username: "daniel", password: "x" }), {
    ok: false,
    code: "network"
  });
});

test("invalid input is rejected before any request", async () => {
  const { controller, calls } = harness([]);
  assert.deepEqual(await controller.login({ username: "", password: "x" }), {
    ok: false,
    code: "username_required",
    field: "username"
  });
  assert.deepEqual(await controller.register({ username: "ab", password: "x" }), {
    ok: false,
    code: "username_invalid",
    field: "username"
  });
  assert.equal(calls.length, 0);
});

test("signing in again as the same user keeps the sync data and asks nothing", async () => {
  const confirmed = [];
  const { controller, store } = harness([tokens()], {
    confirmUserSwitch: async (info) => {
      confirmed.push(info);
      return true;
    }
  });
  await seedSyncData(store);
  await store.setMeta(ACCOUNT_USERNAME_META, "Daniel");
  const result = await controller.login({ username: "daniel", password: PASSWORD });
  assert.deepEqual(result, { ok: true, switched: false });
  assert.deepEqual(confirmed, []);
  assert.equal((await store.listCharacters()).length, 1);
  assert.equal((await store.listOps()).length, 1);
});

test("a declined user switch makes no request and keeps everything", async () => {
  const confirmed = [];
  const { controller, store, calls } = harness([], {
    confirmUserSwitch: async (info) => {
      confirmed.push(info);
      return false;
    }
  });
  await seedSyncData(store);
  await store.setMeta(ACCOUNT_USERNAME_META, "daniel");
  const result = await controller.login({ username: "other", password: PASSWORD });
  assert.deepEqual(result, { ok: false, code: "switch-declined" });
  assert.deepEqual(confirmed, [{ from: "daniel", to: "other", pending: 1 }]);
  assert.equal(calls.length, 0);
  assert.equal((await store.listCharacters()).length, 1);
  assert.equal((await store.listOps()).length, 1);
  assert.equal(await store.getMeta(ACCOUNT_USERNAME_META), "daniel");
  assert.equal(controller.getState().busy, false);
});

test("a confirmed user switch clears the sync data but keeps the device id", async () => {
  const { controller, store } = harness([tokens()], { confirmUserSwitch: async () => true });
  await seedSyncData(store);
  await store.setMeta(ACCOUNT_USERNAME_META, "daniel");
  const result = await controller.login({ username: "other", password: PASSWORD });
  assert.deepEqual(result, { ok: true, switched: true });
  assert.deepEqual(await store.listCharacters(), []);
  assert.deepEqual(await store.listOps(), []);
  assert.equal(await store.getMeta("sync.cursor", "fallback"), "fallback");
  assert.equal(await store.getMeta(DEVICE_ID_META), "dev-1");
  assert.equal(await store.getMeta(ACCOUNT_USERNAME_META), "other");
});

test("a failed login after a confirmed switch does not clear anything", async () => {
  const { controller, store } = harness([failure(401, "invalid_credentials")], {
    confirmUserSwitch: async () => true
  });
  await seedSyncData(store);
  await store.setMeta(ACCOUNT_USERNAME_META, "daniel");
  const result = await controller.login({ username: "other", password: "wrong" });
  assert.deepEqual(result, { ok: false, code: "invalid_credentials" });
  assert.equal((await store.listCharacters()).length, 1);
  assert.equal((await store.listOps()).length, 1);
  assert.equal(await store.getMeta(ACCOUNT_USERNAME_META), "daniel");
});

test("register creates the account and signs in", async () => {
  const { controller, calls } = harness([json(201, { id: "u1", username: "daniel" }), tokens()]);
  const result = await controller.register({ username: " daniel ", password: PASSWORD });
  assert.deepEqual(result, { ok: true, switched: false, registered: true });
  assert.deepEqual(paths(calls), ["POST /auth/register", "POST /auth/login"]);
  assert.deepEqual(JSON.parse(calls[0].init.body), { username: "daniel", password: PASSWORD });
  assert.equal(controller.getState().status, "signed-in");
});

test("a taken username stops the registration before the login", async () => {
  const { controller, calls } = harness([failure(409, "username_taken")]);
  const result = await controller.register({ username: "daniel", password: PASSWORD });
  assert.deepEqual(result, { ok: false, code: "username_taken" });
  assert.equal(calls.length, 1);
  assert.equal(controller.getState().error, "username_taken");
  assert.equal(controller.getState().status, "signed-out");
});

test("a failed login after a successful registration is reported as registered", async () => {
  const { controller } = harness([
    json(201, { id: "u1", username: "daniel" }),
    failure(429, "rate_limited")
  ]);
  const result = await controller.register({ username: "daniel", password: PASSWORD });
  assert.deepEqual(result, { ok: false, code: "rate_limited", registered: true });
});

test("logout clears the session and remembers the last username", async () => {
  const { controller, store, tokenStore, calls } = harness([
    tokens(),
    new Response(null, { status: 204 })
  ]);
  await controller.login({ username: "daniel", password: PASSWORD });
  const result = await controller.logout();
  assert.deepEqual(result, { ok: true, serverRevoked: true });
  assert.deepEqual(controller.getState(), {
    status: "signed-out",
    username: null,
    busy: false,
    error: null
  });
  assert.equal(tokenStore.getAccessToken(), null);
  assert.equal(await store.getMeta(ACCOUNT_USERNAME_META), "daniel");
  assert.deepEqual(paths(calls), ["POST /auth/login", "POST /auth/logout"]);
});

test("logout signs out locally even when the server call fails", async () => {
  const { controller, tokenStore } = harness([tokens(), failure(500, "internal_error")]);
  await controller.login({ username: "daniel", password: PASSWORD });
  const result = await controller.logout();
  assert.deepEqual(result, { ok: true, serverRevoked: false });
  assert.equal(tokenStore.getAccessToken(), null);
  assert.equal(controller.getState().status, "signed-out");
});

test("restore does nothing without a remembered user", async () => {
  const { controller, calls } = harness([]);
  assert.equal((await controller.restore()).status, "signed-out");
  assert.equal(calls.length, 0);
});

test("restore keeps an existing in-memory session without a request", async () => {
  const { controller, store, tokenStore, calls } = harness([]);
  await store.setMeta(ACCOUNT_USERNAME_META, "daniel");
  tokenStore.setAccessToken("t");
  const state = await controller.restore();
  assert.deepEqual(state, { status: "signed-in", username: "daniel", busy: false, error: null });
  assert.equal(calls.length, 0);
});

test("restore refreshes the session for a remembered user", async () => {
  const { controller, store, tokenStore, calls } = harness([tokens("t2")]);
  await store.setMeta(ACCOUNT_USERNAME_META, "daniel");
  const state = await controller.restore();
  assert.deepEqual(state, { status: "signed-in", username: "daniel", busy: false, error: null });
  assert.equal(tokenStore.getAccessToken(), "t2");
  assert.deepEqual(paths(calls), ["POST /auth/refresh"]);
  assert.equal(calls[0].init.body, undefined);
});

test("restore reports an expired session when the refresh is rejected", async () => {
  const { controller, store, tokenStore } = harness([failure(401, "unauthorized")]);
  await store.setMeta(ACCOUNT_USERNAME_META, "daniel");
  const state = await controller.restore();
  assert.deepEqual(state, {
    status: "session-expired",
    username: "daniel",
    busy: false,
    error: "unauthorized"
  });
  assert.equal(tokenStore.getAccessToken(), null);
});

test("restore reports an expired session with a network error when offline", async () => {
  const { controller, store } = harness([new TypeError("fetch failed")]);
  await store.setMeta(ACCOUNT_USERNAME_META, "daniel");
  const state = await controller.restore();
  assert.equal(state.status, "session-expired");
  assert.equal(state.error, "network");
  assert.equal(state.username, "daniel");
});

test("an auth loss reported by the api client expires the session", async () => {
  const { controller, api } = harness([
    tokens(),
    failure(401, "unauthorized"),
    failure(401, "unauthorized")
  ]);
  await controller.login({ username: "daniel", password: PASSWORD });
  await assert.rejects(api.get("/characters"));
  assert.equal(controller.getState().status, "session-expired");
  assert.equal(controller.getState().username, "daniel");
});

test("an auth loss without a known user means signed out", () => {
  const { controller } = harness([]);
  controller.handleAuthLost();
  assert.equal(controller.getState().status, "signed-out");
});

test("a second login while one is running is refused", async () => {
  let release = () => {};
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const { controller } = harness([
    async () => {
      await gate;
      return tokens();
    }
  ]);
  const first = controller.login({ username: "daniel", password: PASSWORD });
  const second = await controller.login({ username: "daniel", password: PASSWORD });
  assert.deepEqual(second, { ok: false, code: "busy" });
  release();
  assert.equal((await first).ok, true);
});

test("a failing listener does not break the flow and unsubscribe works", async () => {
  const { controller } = harness([tokens()]);
  const seen = [];
  controller.subscribe(() => {
    throw new Error("boom");
  });
  const unsubscribe = controller.subscribe((state) => seen.push(state.status));
  unsubscribe();
  const result = await controller.login({ username: "daniel", password: PASSWORD });
  assert.equal(result.ok, true);
  assert.deepEqual(seen, []);
});
