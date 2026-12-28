import test from "node:test";
import assert from "node:assert/strict";

import { createApiClient } from "../../scripts/api/client.js";
import { resolveApiBaseUrl } from "../../scripts/api/config.js";
import { ApiError, ConfigError, NetworkError, TimeoutError } from "../../scripts/api/errors.js";
import { createTokenStore } from "../../scripts/api/token-store.js";

const json = (status, body, headers = {}) =>
  new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers }
  });

function scripted(responders) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const responder = responders.shift();
    if (!responder) throw new Error(`unexpected request: ${init.method} ${url}`);
    return typeof responder === "function" ? responder(url, init) : responder;
  };
  return { calls, fetchImpl };
}

function memoryStorage() {
  const map = new Map();
  return {
    map,
    get: async (key) => map.get(key),
    set: async (key, value) => void map.set(key, value),
    remove: async (key) => void map.delete(key)
  };
}

const BASE = "http://api.test/api/v1";

function webClient(responders, extra = {}) {
  const tokenStore = createTokenStore();
  const script = scripted(responders);
  let lost = 0;
  const client = createApiClient({
    baseUrl: BASE,
    tokenStore,
    fetchImpl: script.fetchImpl,
    randomId: () => "req-1",
    onAuthLost: () => {
      lost += 1;
    },
    ...extra
  });
  return { client, tokenStore, calls: script.calls, lost: () => lost };
}

test("WAVE1-C2: requests carry auth, request id, client kind, json body and cookie credentials", async () => {
  const { client, tokenStore, calls } = webClient([json(200, { ok: true })]);
  tokenStore.setAccessToken("access-1");
  await client.post("/characters", { name: "A" }, { idempotencyKey: "key-1", query: { limit: 5 } });
  const { url, init } = calls[0];
  assert.equal(url, `${BASE}/characters?limit=5`);
  assert.equal(init.method, "POST");
  assert.equal(init.headers.Authorization, "Bearer access-1");
  assert.equal(init.headers["X-Request-ID"], "req-1");
  assert.equal(init.headers["X-Client"], "web");
  assert.equal(init.headers["Idempotency-Key"], "key-1");
  assert.equal(init.headers["Content-Type"], "application/json");
  assert.equal(init.credentials, "include");
  assert.equal(init.body, JSON.stringify({ name: "A" }));
  assert.ok(!url.includes("access-1"));
});

test("WAVE1-C2: register sends no Authorization header", async () => {
  const { client, tokenStore, calls } = webClient([json(201, { id: "u1", username: "daniel" })]);
  tokenStore.setAccessToken("access-1");
  await client.register({ username: "daniel", password: "long-enough-pass" });
  assert.equal(calls[0].init.headers.Authorization, undefined);
});

test("WAVE1-C2: login stores the access token in memory and later requests use it", async () => {
  const { client, tokenStore, calls } = webClient([
    json(200, { access_token: "a1", expires_in: 900 }),
    json(200, [])
  ]);
  assert.deepEqual(await client.login({ username: "d", password: "p" }), { expiresIn: 900 });
  assert.equal(tokenStore.getAccessToken(), "a1");
  await client.get("/characters");
  assert.equal(calls[1].init.headers.Authorization, "Bearer a1");
});

test("WAVE1-C2: a 401 triggers one refresh and one retry with the new token", async () => {
  const { client, tokenStore, calls } = webClient([
    json(401, { error: { code: "unauthorized", message: "expired" } }),
    json(200, { access_token: "a2", expires_in: 900 }),
    json(200, { ok: true })
  ]);
  tokenStore.setAccessToken("a1");
  assert.deepEqual(await client.get("/characters"), { ok: true });
  assert.deepEqual(calls.map((call) => `${call.init.method} ${call.url.replace(BASE, "")}`), [
    "GET /characters",
    "POST /auth/refresh",
    "GET /characters"
  ]);
  assert.equal(calls[1].init.body, undefined);
  assert.equal(calls[1].init.headers.Authorization, undefined);
  assert.equal(calls[2].init.headers.Authorization, "Bearer a2");
});

test("WAVE1-C2: parallel 401 responses share a single refresh", async () => {
  const unauthorized = () => json(401, { error: { code: "unauthorized", message: "expired" } });
  const { client, tokenStore, calls } = webClient([
    unauthorized,
    unauthorized,
    unauthorized,
    json(200, { access_token: "a2", expires_in: 900 }),
    json(200, { n: 1 }),
    json(200, { n: 2 }),
    json(200, { n: 3 })
  ]);
  tokenStore.setAccessToken("a1");
  await Promise.all([client.get("/a"), client.get("/b"), client.get("/c")]);
  assert.equal(calls.filter((call) => call.url.endsWith("/auth/refresh")).length, 1);
});

test("WAVE1-C2: a second 401 after refresh is not retried again", async () => {
  const unauthorized = () => json(401, { error: { code: "unauthorized", message: "no" } });
  const { client, tokenStore, calls } = webClient([
    unauthorized,
    json(200, { access_token: "a2", expires_in: 900 }),
    unauthorized
  ]);
  tokenStore.setAccessToken("a1");
  await assert.rejects(client.get("/characters"), (error) => error instanceof ApiError && error.status === 401);
  assert.equal(calls.length, 3);
});

test("WAVE1-C2: a rejected refresh clears tokens, reports auth loss once and raises unauthorized", async () => {
  const { client, tokenStore, lost } = webClient([
    json(401, { error: { code: "unauthorized", message: "expired" } }),
    json(401, { error: { code: "unauthorized", message: "refresh rejected" } })
  ]);
  tokenStore.setAccessToken("a1");
  await assert.rejects(client.get("/characters"), (error) => error.code === "unauthorized");
  assert.equal(tokenStore.getAccessToken(), null);
  assert.equal(lost(), 1);
});

test("WAVE1-C2: a network failure during refresh keeps the session (offline is not logout)", async () => {
  const storage = memoryStorage();
  storage.map.set("aurelia.refresh_token", "r1");
  const tokenStore = createTokenStore({ secureStorage: storage });
  const script = scripted([
    json(401, { error: { code: "unauthorized", message: "expired" } }),
    () => {
      throw new TypeError("fetch failed");
    }
  ]);
  let lost = 0;
  const client = createApiClient({
    baseUrl: BASE,
    tokenStore,
    clientKind: "mobile",
    fetchImpl: script.fetchImpl,
    onAuthLost: () => {
      lost += 1;
    }
  });
  tokenStore.setAccessToken("a1");
  await assert.rejects(client.get("/characters"), (error) => error instanceof NetworkError);
  assert.equal(storage.map.get("aurelia.refresh_token"), "r1");
  assert.equal(tokenStore.getAccessToken(), "a1");
  assert.equal(lost, 0);
});

test("WAVE1-C2: mobile refresh sends the stored token in the body and stores the rotated one", async () => {
  const storage = memoryStorage();
  storage.map.set("aurelia.refresh_token", "r1");
  const tokenStore = createTokenStore({ secureStorage: storage });
  const script = scripted([
    json(401, { error: { code: "unauthorized", message: "expired" } }),
    json(200, { access_token: "a2", expires_in: 900, refresh_token: "r2" }),
    json(200, { ok: true })
  ]);
  const client = createApiClient({ baseUrl: BASE, tokenStore, clientKind: "mobile", fetchImpl: script.fetchImpl });
  tokenStore.setAccessToken("a1");
  await client.get("/characters");
  assert.deepEqual(JSON.parse(script.calls[1].init.body), { refresh_token: "r1", client: "mobile" });
  assert.equal(script.calls[1].init.credentials, "omit");
  assert.equal(script.calls[1].init.headers["X-Client"], "mobile");
  assert.equal(storage.map.get("aurelia.refresh_token"), "r2");
});

test("WAVE1-C2: server errors map to ApiError with code, request id and details", async () => {
  const { client } = webClient([
    json(409, { error: { code: "version_conflict", message: "stale", request_id: "r-9", details: { version: 7 } } })
  ]);
  await assert.rejects(client.put("/characters/1", { base_version: 1 }), (error) => {
    assert.ok(error instanceof ApiError);
    assert.deepEqual([error.status, error.code, error.requestId, error.details], [409, "version_conflict", "r-9", { version: 7 }]);
    return true;
  });
});

test("WAVE1-C2: a non-JSON error body becomes a generic http_error", async () => {
  const { client } = webClient([new Response("<html>bad gateway</html>", { status: 502 })]);
  await assert.rejects(client.get("/characters"), (error) => error.code === "http_error" && error.status === 502);
});

test("WAVE1-C2: a successful but non-JSON body is reported as invalid_response", async () => {
  const { client } = webClient([new Response("not json", { status: 200 })]);
  await assert.rejects(client.get("/characters"), (error) => error.code === "invalid_response");
});

test("WAVE1-C2: timeouts and network failures have their own error types", async () => {
  const hang = (_url, init) =>
    new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    });
  const slow = webClient([hang], { timeoutMs: 20 });
  await assert.rejects(slow.client.get("/x"), (error) => error instanceof TimeoutError);
  const down = webClient([
    () => {
      throw new TypeError("fetch failed");
    }
  ]);
  await assert.rejects(down.client.get("/x"), (error) => error instanceof NetworkError);
});

test("WAVE1-C2: an external abort is not reported as a timeout", async () => {
  const hang = (_url, init) =>
    new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    });
  const { client } = webClient([hang]);
  const controller = new AbortController();
  const pending = client.get("/x", { signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, (error) => error.name === "AbortError" && !(error instanceof TimeoutError));
});

test("WAVE1-C2: logout clears local tokens even when the server call fails", async () => {
  const { client, tokenStore } = webClient([
    () => {
      throw new TypeError("fetch failed");
    }
  ]);
  tokenStore.setAccessToken("a1");
  assert.equal(await client.logout(), false);
  assert.equal(tokenStore.getAccessToken(), null);
});

test("WAVE1-C2: error messages never contain the password or tokens", async () => {
  const { client } = webClient([json(401, { error: { code: "unauthorized", message: "Bad credentials" } })]);
  await assert.rejects(client.login({ username: "d", password: "s3cret-pass" }), (error) => {
    const dump = `${error.message} ${JSON.stringify(error)}`;
    assert.ok(!dump.includes("s3cret-pass"));
    return true;
  });
});

test("WAVE1-C2: configuration errors are explicit", async () => {
  const tokenStore = createTokenStore();
  assert.throws(() => createApiClient({ baseUrl: "", tokenStore }), ConfigError);
  assert.throws(() => createApiClient({ baseUrl: BASE }), ConfigError);
  assert.throws(() => createApiClient({ baseUrl: BASE, tokenStore, clientKind: "tv" }), ConfigError);
  assert.throws(() => createApiClient({ baseUrl: BASE, tokenStore, clientKind: "mobile" }), ConfigError);
  const { client } = webClient([]);
  await assert.rejects(client.get("characters"), TypeError);
});

test("WAVE1-C2: the base URL depends on the host and production must be configured", () => {
  assert.equal(resolveApiBaseUrl("localhost"), "http://127.0.0.1:8000/api/v1");
  assert.equal(resolveApiBaseUrl("127.0.0.1"), "http://127.0.0.1:8000/api/v1");
  assert.throws(() => resolveApiBaseUrl("app.example.com"), ConfigError);
  assert.equal(resolveApiBaseUrl("app.example.com", { production: "https://api.example.com/api/v1" }), "https://api.example.com/api/v1");
});
