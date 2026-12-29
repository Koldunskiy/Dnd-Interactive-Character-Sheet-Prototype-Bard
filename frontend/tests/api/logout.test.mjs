import test from "node:test";
import assert from "node:assert/strict";
import { createApiClient } from "../../scripts/api/client.js";

function fakeStore({ secure, refreshToken = null }) {
  const state = { access: "access-1", refresh: refreshToken, cleared: 0 };
  return {
    state,
    hasSecureStorage: secure,
    getAccessToken: () => state.access,
    setAccessToken: (value) => {
      state.access = value;
    },
    getRefreshToken: async () => state.refresh,
    setRefreshToken: async (value) => {
      state.refresh = value;
    },
    clear: async () => {
      state.access = null;
      state.refresh = null;
      state.cleared += 1;
    }
  };
}

function fakeFetch(status = 204) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init });
    return {
      ok: status < 400,
      status,
      headers: { get: () => null },
      text: async () => ""
    };
  };
  return { calls, impl };
}

test("a mobile logout sends the refresh token so the server can revoke the family", async () => {
  const store = fakeStore({ secure: true, refreshToken: "refresh-1" });
  const { calls, impl } = fakeFetch();
  const client = createApiClient({
    baseUrl: "https://api.example",
    tokenStore: store,
    clientKind: "mobile",
    fetchImpl: impl
  });
  assert.equal(await client.logout(), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.example/auth/logout");
  assert.equal(calls[0].init.method, "POST");
  assert.deepEqual(JSON.parse(calls[0].init.body), { refresh_token: "refresh-1", client: "mobile" });
  assert.equal(calls[0].init.headers["X-Client"], "mobile");
  assert.equal(store.state.cleared, 1);
});

test("a mobile logout without a stored refresh token still clears the local session", async () => {
  const store = fakeStore({ secure: true });
  const { calls, impl } = fakeFetch();
  const client = createApiClient({
    baseUrl: "https://api.example",
    tokenStore: store,
    clientKind: "mobile",
    fetchImpl: impl
  });
  assert.equal(await client.logout(), true);
  assert.equal(calls[0].init.body, undefined);
  assert.equal(store.state.cleared, 1);
});

test("a web logout relies on the cookie and sends no body", async () => {
  const store = fakeStore({ secure: false });
  const { calls, impl } = fakeFetch();
  const client = createApiClient({
    baseUrl: "https://api.example",
    tokenStore: store,
    clientKind: "web",
    fetchImpl: impl
  });
  assert.equal(await client.logout(), true);
  assert.equal(calls[0].init.body, undefined);
  assert.equal(calls[0].init.credentials, "include");
  assert.equal(store.state.cleared, 1);
});

test("a failed logout request still clears the local session and reports it", async () => {
  const store = fakeStore({ secure: true, refreshToken: "refresh-1" });
  const impl = async () => {
    throw new TypeError("offline");
  };
  const client = createApiClient({
    baseUrl: "https://api.example",
    tokenStore: store,
    clientKind: "mobile",
    fetchImpl: impl
  });
  assert.equal(await client.logout(), false);
  assert.equal(store.state.cleared, 1);
});
