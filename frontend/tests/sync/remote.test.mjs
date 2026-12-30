import test from "node:test";
import assert from "node:assert/strict";
import { META } from "../../scripts/sync/engine.js";
import { applyRemoteIfAny } from "../../scripts/sync/remote-apply.js";
import { acknowledgeRemote, findRemoteUpdate, sameSheet } from "../../scripts/sync/remote.js";
import { createMemoryStore } from "../helpers/memory-store.mjs";

const sheet = (hp = 20) => ({
  schemaVersion: 1,
  profile: { id: "hero", name: "Hero" },
  combat: { hp: { current: hp, max: 20 } },
  notes: ["a"]
});

async function seed(store, overrides = {}) {
  const record = {
    id: "s1",
    clientKey: "hero",
    name: "Hero",
    schemaVersion: 1,
    data: sheet(),
    baseVersion: 3,
    ...overrides
  };
  await store.putCharacter(record);
  await store.setMeta(META.remote, [record.id]);
  return record;
}

test("W1b: sameSheet compares nested data regardless of key order", () => {
  assert.equal(sameSheet({ a: 1, b: { c: [1, 2] } }, { b: { c: [1, 2] }, a: 1 }), true);
  assert.equal(sameSheet({ a: 1 }, { a: 2 }), false);
  assert.equal(sameSheet({ a: [1, 2] }, { a: [1] }), false);
  assert.equal(sameSheet({ a: 1 }, { a: 1, b: 2 }), false);
  assert.equal(sameSheet([1], { 0: 1 }), false);
  assert.equal(sameSheet(null, null), true);
});

test("W1b: nothing is found without a remote mark", async () => {
  const store = createMemoryStore();
  await store.putCharacter({ id: "s1", clientKey: "hero", name: "Hero", data: sheet(), baseVersion: 3 });
  assert.equal(await findRemoteUpdate({ store, clientKey: "hero" }), null);
});

test("W1b: a marked character is returned with its server version and data", async () => {
  const store = createMemoryStore();
  await seed(store);
  const update = await findRemoteUpdate({ store, clientKey: "hero" });
  assert.deepEqual(update, { characterId: "s1", clientKey: "hero", version: 3, sheet: sheet() });
  assert.equal(await findRemoteUpdate({ store, clientKey: "other" }), null);
});

test("W1b: pending local operations are applied on top of the server data", async () => {
  const store = createMemoryStore();
  const record = await seed(store);
  await store.commitLocalChange(record, {
    characterId: "s1",
    baseVersion: 3,
    patch: [{ op: "replace", path: "/combat/hp/current", value: 5 }]
  });
  const update = await findRemoteUpdate({ store, clientKey: "hero" });
  assert.equal(update.sheet.combat.hp.current, 5);
  assert.deepEqual((await store.getCharacter("s1")).data, sheet());
});

test("W1b: a pending operation that no longer applies hides the update", async () => {
  const store = createMemoryStore();
  const record = await seed(store);
  await store.commitLocalChange(record, {
    characterId: "s1",
    baseVersion: 3,
    patch: [{ op: "replace", path: "/missing/value", value: 1 }]
  });
  assert.equal(await findRemoteUpdate({ store, clientKey: "hero" }), null);
});

test("W1b: duplicates, newer schemas and removed records hide the update", async () => {
  const duplicated = createMemoryStore();
  await seed(duplicated);
  await duplicated.setMeta(META.duplicates, [{ characterId: "l1", serverId: "s1", clientKey: "hero" }]);
  assert.equal(await findRemoteUpdate({ store: duplicated, clientKey: "hero" }), null);
  const newer = createMemoryStore();
  await seed(newer, { schemaVersion: 2 });
  assert.equal(await findRemoteUpdate({ store: newer, clientKey: "hero" }), null);
  const removed = createMemoryStore();
  await removed.setMeta(META.remote, ["gone"]);
  assert.equal(await findRemoteUpdate({ store: removed, clientKey: "hero" }), null);
});

test("W1b: acknowledging removes only that character from the remote marks", async () => {
  const store = createMemoryStore();
  await store.setMeta(META.remote, ["s1", "s2"]);
  await acknowledgeRemote(store, "s1");
  assert.deepEqual(await store.getMeta(META.remote), ["s2"]);
  await acknowledgeRemote(store, "unknown");
  assert.deepEqual(await store.getMeta(META.remote), ["s2"]);
});

function fakeSession(initial) {
  let current = structuredClone(initial);
  const calls = [];
  return {
    calls,
    getState: () => current,
    context: { characterId: "hero", sessionGeneration: 1, stateRevision: 0 },
    updateSessionState(context, updater, options) {
      calls.push({ context, options });
      if (calls.length === 1 && initial.reject) return { status: "rejected", reason: "stale-revision" };
      current = updater(structuredClone(current));
      return { status: "applied", revision: 1 };
    }
  };
}

const merge = (defaults, persisted) => ({ ...defaults, ...persisted });
const descriptorFor = (id) => (id === "hero" ? { defaults: { extra: true } } : undefined);

function deps(store, session) {
  return {
    store,
    context: session.context,
    getState: session.getState,
    updateSessionState: session.updateSessionState,
    mergeCharacterState: merge,
    getCharacterDescriptor: descriptorFor
  };
}

test("W1b: an update is merged into the open sheet, keeps the local ui and is acknowledged", async () => {
  const store = createMemoryStore();
  await seed(store, { data: sheet(7) });
  const session = fakeSession({ ...sheet(20), ui: { tab: "spells" } });
  const result = await applyRemoteIfAny(deps(store, session));
  assert.deepEqual(result, { status: "applied", version: 3 });
  assert.equal(session.getState().combat.hp.current, 7);
  assert.deepEqual(session.getState().ui, { tab: "spells" });
  assert.equal(session.getState().extra, true);
  assert.deepEqual(session.calls[0].options.metadata, {
    kind: "remote-apply",
    characterId: "hero",
    version: 3
  });
  assert.deepEqual(await store.getMeta(META.remote), []);
});

test("W1b: an update equal to the open sheet is only acknowledged", async () => {
  const store = createMemoryStore();
  await seed(store, { data: sheet(20) });
  const session = fakeSession({ ...sheet(20), ui: { tab: "x" } });
  const result = await applyRemoteIfAny(deps(store, session));
  assert.deepEqual(result, { status: "unchanged" });
  assert.equal(session.calls.length, 0);
  assert.deepEqual(await store.getMeta(META.remote), []);
});

test("W1b: a rejected session update is deferred and stays marked", async () => {
  const store = createMemoryStore();
  await seed(store, { data: sheet(7) });
  const session = fakeSession({ ...sheet(20), ui: {}, reject: true });
  const result = await applyRemoteIfAny(deps(store, session));
  assert.deepEqual(result, { status: "deferred", reason: "stale-revision" });
  assert.deepEqual(await store.getMeta(META.remote), ["s1"]);
});

test("W1b: nothing happens without a mark or without a descriptor", async () => {
  const empty = createMemoryStore();
  const session = fakeSession({ ...sheet(), ui: {} });
  assert.deepEqual(await applyRemoteIfAny(deps(empty, session)), { status: "none" });
  const store = createMemoryStore();
  await seed(store, { clientKey: "stranger", data: sheet(7) });
  const stranger = fakeSession({ ...sheet(), ui: {} });
  stranger.context = { characterId: "stranger", sessionGeneration: 1, stateRevision: 0 };
  assert.deepEqual(await applyRemoteIfAny(deps(store, stranger)), { status: "none" });
  assert.equal(stranger.calls.length, 0);
});
