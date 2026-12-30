import test from "node:test";
import assert from "node:assert/strict";
import { IMPORT_SKIP_META } from "../../scripts/sync/account.js";
import { createSyncBridge } from "../../scripts/sync/bridge.js";
import { createDecisions } from "../../scripts/sync/decisions.js";
import { createLocalImporter } from "../../scripts/sync/import-local.js";
import { BASELINE_PREFIX, META } from "../../scripts/sync/meta.js";
import { createMemoryStore } from "../helpers/memory-store.mjs";

globalThis.fetch = async () => {
  throw new Error("unexpected network access");
};

const OPEN = { kind: "session-open", persistenceResult: { ok: true } };

const stateOf = (id, hp = 20) => ({
  schemaVersion: 1,
  profile: { id, name: id, level: 3 },
  combat: { hp: { current: hp, max: 20 } },
  ui: { tab: "sheet" }
});

const listing = (...states) => async () => ({
  sheets: states.map((state) => ({ id: state.profile.id, state })),
  skipped: []
});

function setup(states = []) {
  const store = createMemoryStore();
  const bridge = createSyncBridge({ store });
  const importer = createLocalImporter({ store, bridge, listSheets: listing(...states) });
  return { store, bridge, importer };
}

async function seedServerRecord(store, clientKey, hp) {
  const data = {
    schemaVersion: 1,
    profile: { id: clientKey, name: clientKey, level: 3 },
    combat: { hp: { current: hp, max: 20 } }
  };
  await store.putCharacter({
    id: `server-${clientKey}`,
    clientKey,
    name: clientKey,
    schemaVersion: 1,
    data,
    baseVersion: 3,
    dirty: false
  });
  await store.setMeta(META.remote, [`server-${clientKey}`]);
}

test("every saved sheet becomes a local record that is not on the server yet", async () => {
  const { store, importer } = setup([stateOf("aurelia"), stateOf("sara-velaris", 15)]);
  const summary = await importer.run();
  const records = await store.listCharacters();
  assert.deepEqual(
    records.map((record) => record.clientKey).sort(),
    ["aurelia", "sara-velaris"]
  );
  assert.ok(records.every((record) => record.baseVersion === 0 && record.dirty === true));
  assert.ok(records.every((record) => !Object.hasOwn(record.data, "ui")));
  assert.equal(summary.created, 2);
  assert.deepEqual(await store.listOps(), []);
  const baseline = await store.getMeta(`${BASELINE_PREFIX}sara-velaris`);
  assert.equal(baseline.combat.hp.current, 15);
  assert.equal(Object.hasOwn(baseline, "ui"), false);
});

test("a repeated import creates nothing and queues nothing", async () => {
  const { store, importer } = setup([stateOf("aurelia"), stateOf("sara-velaris")]);
  await importer.run();
  const before = (await store.listCharacters()).map((record) => record.id).sort();
  const second = await importer.run();
  const after = (await store.listCharacters()).map((record) => record.id).sort();
  assert.deepEqual(after, before);
  assert.equal(second.created, 0);
  assert.equal(second.unchanged, 2);
  assert.deepEqual(await store.listOps(), []);
});

test("a character that was already opened is left alone", async () => {
  const { store, bridge, importer } = setup([stateOf("aurelia")]);
  await bridge.handle(stateOf("aurelia"), OPEN);
  const [opened] = await store.listCharacters();
  const summary = await importer.run();
  const records = await store.listCharacters();
  assert.equal(records.length, 1);
  assert.equal(records[0].id, opened.id);
  assert.equal(summary.created, 0);
  assert.equal(summary.unchanged, 1);
});

test("a server record with the same sheet is not flagged", async () => {
  const { store, importer } = setup([stateOf("sara-velaris", 9)]);
  await seedServerRecord(store, "sara-velaris", 9);
  const summary = await importer.run();
  assert.equal(summary.diverged, 0);
  assert.equal(summary.unchanged, 1);
  assert.deepEqual(await store.getMeta(META.diverged, []), []);
  assert.deepEqual(await store.getMeta(META.remote, []), ["server-sara-velaris"]);
  assert.equal((await store.listCharacters()).length, 1);
  assert.deepEqual(await store.listOps(), []);
});

test("a different local sheet next to a server record becomes a decision", async () => {
  const { store, importer } = setup([stateOf("sara-velaris", 12)]);
  await seedServerRecord(store, "sara-velaris", 7);
  const summary = await importer.run();
  assert.equal(summary.diverged, 1);
  assert.deepEqual(await store.getMeta(META.diverged, []), [
    { characterId: "server-sara-velaris", clientKey: "sara-velaris" }
  ]);
  assert.deepEqual(await store.getMeta(META.remote, []), []);
  const baseline = await store.getMeta(`${BASELINE_PREFIX}sara-velaris`);
  assert.equal(baseline.combat.hp.current, 12);
  assert.deepEqual(await store.listOps(), []);
  const records = await store.listCharacters();
  assert.equal(records.length, 1);
  assert.equal(records[0].data.combat.hp.current, 7);
  assert.equal(records[0].baseVersion, 3);

  const decisions = createDecisions({ store, rejectOp: async () => {} });
  const [entry] = await decisions.list();
  assert.equal(entry.kind, "diverged");
  assert.equal(entry.needsConfirm, true);
  assert.equal(entry.fields[0].path, "/combat/hp/current");
  assert.equal(entry.fields[0].local, 12);
  assert.equal(entry.fields[0].server, 7);
});

test("choosing mine for the flagged character queues the local sheet", async () => {
  const { store, importer } = setup([stateOf("sara-velaris", 12)]);
  await seedServerRecord(store, "sara-velaris", 7);
  await importer.run();
  const decisions = createDecisions({ store, rejectOp: async () => {} });
  await decisions.resolve("server-sara-velaris", "mine");
  const ops = await store.listOps();
  assert.equal(ops.length, 1);
  assert.equal(ops[0].baseVersion, 3);
  assert.deepEqual(ops[0].patch, [{ op: "replace", path: "/combat/hp/current", value: 12 }]);
  assert.deepEqual(await store.getMeta(META.diverged, []), []);
});

test("choosing theirs for the flagged character queues the server data for the sheet", async () => {
  const { store, importer } = setup([stateOf("sara-velaris", 12)]);
  await seedServerRecord(store, "sara-velaris", 7);
  await importer.run();
  const decisions = createDecisions({ store, rejectOp: async () => {} });
  await decisions.resolve("server-sara-velaris", "theirs");
  assert.deepEqual(await store.listOps(), []);
  assert.deepEqual(await store.getMeta(META.remote, []), ["server-sara-velaris"]);
  assert.deepEqual(await store.getMeta(META.diverged, []), []);
});

test("the skip mark disables the import without reading any sheet", async () => {
  const store = createMemoryStore();
  const bridge = createSyncBridge({ store });
  let listed = 0;
  const importer = createLocalImporter({
    store,
    bridge,
    listSheets: async () => {
      listed += 1;
      return { sheets: [], skipped: [] };
    }
  });
  await store.setMeta(IMPORT_SKIP_META, true);
  const summary = await importer.run();
  assert.equal(summary.declined, true);
  assert.equal(listed, 0);
  assert.deepEqual(await store.listCharacters(), []);
});

test("an unavailable listing and sheets without an id create nothing", async () => {
  const store = createMemoryStore();
  const bridge = createSyncBridge({ store });
  const importer = createLocalImporter({
    store,
    bridge,
    listSheets: async () => ({
      sheets: [{ id: "x", state: { profile: {} } }, { id: "y", state: null }],
      skipped: [{ id: "z", reason: "missing" }],
      unavailable: true
    })
  });
  const summary = await importer.run();
  assert.equal(summary.created, 0);
  assert.equal(summary.skipped, 3);
  assert.equal(summary.unavailable, true);
  assert.deepEqual(await store.listCharacters(), []);
});

test("a session-open and the import of the same character make one record", async () => {
  const { store, bridge, importer } = setup([stateOf("aurelia")]);
  await Promise.all([bridge.handle(stateOf("aurelia"), OPEN), importer.run()]);
  assert.equal((await store.listCharacters()).length, 1);
  assert.deepEqual(await store.listOps(), []);
});
