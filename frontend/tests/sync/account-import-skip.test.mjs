import test from "node:test";
import assert from "node:assert/strict";
import {
  ACCOUNT_USERNAME_META,
  DEVICE_ID_META,
  IMPORT_SKIP_META,
  createAccountController
} from "../../scripts/sync/account.js";
import { createMemoryStore } from "../helpers/memory-store.mjs";

globalThis.fetch = async () => {
  throw new Error("unexpected network access");
};

const PASSWORD = "secret-pass-123";

function setup({ loginFails = false, confirm = async () => true } = {}) {
  const store = createMemoryStore();
  const api = {
    async login() {
      if (loginFails) throw new Error("boom");
    }
  };
  const account = createAccountController({
    api,
    tokenStore: { getAccessToken: () => "token" },
    store,
    confirmUserSwitch: confirm
  });
  return { store, account };
}

test("a first sign-in does not mark the import as skipped", async () => {
  const { store, account } = setup();
  const result = await account.login({ username: "daniel", password: PASSWORD });
  assert.equal(result.ok, true);
  assert.equal(await store.getMeta(IMPORT_SKIP_META, null), null);
});

test("signing in again as the same user does not mark the import as skipped", async () => {
  const { store, account } = setup();
  await store.setMeta(ACCOUNT_USERNAME_META, "daniel");
  const result = await account.login({ username: "Daniel", password: PASSWORD });
  assert.equal(result.ok, true);
  assert.equal(result.switched, false);
  assert.equal(await store.getMeta(IMPORT_SKIP_META, null), null);
});

test("a confirmed user switch clears the data and marks the import as skipped", async () => {
  const { store, account } = setup();
  await store.setMeta(ACCOUNT_USERNAME_META, "daniel");
  await store.setMeta(DEVICE_ID_META, "device-1");
  await store.setMeta("sync.cursor", 5);
  const result = await account.login({ username: "other", password: PASSWORD });
  assert.equal(result.switched, true);
  assert.equal(await store.getMeta(IMPORT_SKIP_META, null), true);
  assert.equal(await store.getMeta("sync.cursor", null), null);
  assert.equal(await store.getMeta(DEVICE_ID_META, null), "device-1");
  assert.equal(await store.getMeta(ACCOUNT_USERNAME_META, null), "other");
});

test("a declined user switch changes nothing", async () => {
  const { store, account } = setup({ confirm: async () => false });
  await store.setMeta(ACCOUNT_USERNAME_META, "daniel");
  await store.setMeta("sync.cursor", 5);
  const result = await account.login({ username: "other", password: PASSWORD });
  assert.deepEqual(result, { ok: false, code: "switch-declined" });
  assert.equal(await store.getMeta(IMPORT_SKIP_META, null), null);
  assert.equal(await store.getMeta("sync.cursor", null), 5);
});

test("a failed sign-in during a switch changes nothing", async () => {
  const { store, account } = setup({ loginFails: true });
  await store.setMeta(ACCOUNT_USERNAME_META, "daniel");
  await store.setMeta("sync.cursor", 5);
  const result = await account.login({ username: "other", password: PASSWORD });
  assert.equal(result.ok, false);
  assert.equal(await store.getMeta(IMPORT_SKIP_META, null), null);
  assert.equal(await store.getMeta("sync.cursor", null), 5);
});
