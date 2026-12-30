import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_FIELDS,
  createDecisions,
  dropBase,
  findConflicts,
  lastOpValue,
  readBase,
  writeBase
} from "../../scripts/sync/decisions.js";
import { META } from "../../scripts/sync/meta.js";
import { createMemoryStore } from "../helpers/memory-store.mjs";

const sheet = (hp = 20, extra = {}) => ({
  schemaVersion: 1,
  profile: { id: "hero", name: "Hero", level: 3 },
  combat: { hp: { current: hp, max: 20 }, initiative: 2 },
  inventory: { currency: { gp: 5 } },
  ...extra
});
const patch = (path, value) => [{ op: "replace", path, value }];
const HP = "/combat/hp/current";

function setup() {
  const store = createMemoryStore();
  const rejected = [];
  const decisions = createDecisions({
    store,
    rejectOp: async (op, error) => {
      await store.removeOps([op.opId]);
      rejected.push({ opId: op.opId, error });
    }
  });
  return { store, decisions, rejected };
}

async function seedUploaded(store, { id = "c1", base = 5, data = sheet(), ops = [] } = {}) {
  const record = { id, clientKey: "hero", name: "Hero", schemaVersion: 1, data, baseVersion: base };
  await store.putCharacter(record);
  for (const [opId, entries] of ops) {
    await store.commitLocalChange(record, { characterId: id, baseVersion: base, patch: entries, opId });
  }
}

async function seedClientConflict(store, { serverHp = 9, localHp = 18, base = 5 } = {}) {
  await seedUploaded(store, { base, ops: [["op-1", patch(HP, localHp)]] });
  await store.setMeta(META.conflicts, [
    {
      opId: "op-1",
      characterId: "c1",
      serverVersion: 6,
      conflicts: [{ path: HP, server_value: serverHp }],
      serverData: sheet(serverHp, { server: true }),
      serverName: "Server Hero",
      serverSchemaVersion: 1
    }
  ]);
  await store.setMeta(META.blocked, ["c1"]);
  await store.setMeta(META.pushBatch, { key: "k", changes: [] });
}

async function seedDuplicate(store, { local = sheet(12), server = sheet(20) } = {}) {
  await store.putCharacter({ id: "local", clientKey: "hero", name: "Hero", data: local, baseVersion: 0, dirty: true });
  await store.setMeta(META.duplicates, [
    {
      characterId: "local",
      serverId: "srv",
      clientKey: "hero",
      serverVersion: 4,
      serverName: "Server Hero",
      serverSchemaVersion: 1,
      serverData: server
    }
  ]);
  await store.setMeta(META.blocked, ["local"]);
}

test("W3a: base snapshots are read only for the version they belong to", async () => {
  const store = createMemoryStore();
  await writeBase(store, "c1", 5, sheet());
  assert.deepEqual((await readBase(store, "c1", 5)).data, sheet());
  assert.equal(await readBase(store, "c1", 6), null);
  await dropBase(store, "c1");
  assert.equal(await readBase(store, "c1", 5), null);
});

test("W3a: lastOpValue returns the newest value written to a path", () => {
  const ops = [
    { patch: patch(HP, 10) },
    { patch: [...patch("/combat/initiative", 1), ...patch(HP, 7)] }
  ];
  assert.equal(lastOpValue(ops, HP), 7);
  assert.equal(lastOpValue(ops, "/combat/ki"), undefined);
  assert.equal(lastOpValue([{ patch: [{ op: "remove", path: HP }] }], HP), undefined);
});

test("W3a: findConflicts reports critical overlaps with different values only", () => {
  const ops = [{ patch: patch(HP, 18) }];
  assert.deepEqual(findConflicts(sheet(20), sheet(9), ops), [{ path: HP, server_value: 9 }]);
  assert.deepEqual(findConflicts(sheet(20), sheet(18), ops), []);
  assert.deepEqual(findConflicts(sheet(20), sheet(20), ops), []);
  const other = [{ patch: patch("/combat/initiative", 4) }];
  assert.deepEqual(findConflicts(sheet(20), sheet(9), other), []);
  const wholeHp = [{ patch: patch("/combat/hp", { current: 1, max: 20 }) }];
  assert.deepEqual(findConflicts(sheet(20), sheet(9), wholeHp), [
    { path: "/combat/hp", server_value: { current: 9, max: 20 } }
  ]);
});

test("W3a: a client conflict is listed with local and server values", async () => {
  const { store, decisions } = setup();
  await seedClientConflict(store);
  const [item] = await decisions.list();
  assert.deepEqual(item, {
    kind: "conflict",
    characterId: "c1",
    clientKey: "hero",
    pendingCount: 1,
    needsConfirm: true,
    autoChoice: null,
    fields: [{ path: HP, local: 18, server: 9 }],
    moreFields: 0
  });
});

test("W3a: a conflict whose values agree now is settled with mine", async () => {
  const { store, decisions } = setup();
  await seedClientConflict(store, { serverHp: 18, localHp: 18 });
  const [item] = await decisions.list();
  assert.equal(item.autoChoice, "mine");
});

test("W3a: the field list is capped and the rest is counted", async () => {
  const { store, decisions } = setup();
  await seedClientConflict(store);
  const many = Array.from({ length: MAX_FIELDS + 2 }, (_, index) => ({
    path: `/inventory/items/${index}`,
    server_value: index
  }));
  const [entry] = await store.getMeta(META.conflicts);
  await store.setMeta(META.conflicts, [{ ...entry, conflicts: many }]);
  const [item] = await decisions.list();
  assert.equal(item.fields.length, MAX_FIELDS);
  assert.equal(item.moreFields, 2);
});

test("W3a: mine on a client conflict keeps the local edits on top of the server data", async () => {
  const { store, decisions } = setup();
  await seedClientConflict(store);
  assert.deepEqual(await decisions.resolve("c1", "mine"), { kind: "conflict", choice: "mine" });
  const record = await store.getCharacter("c1");
  assert.equal(record.baseVersion, 6);
  assert.equal(record.data.combat.hp.current, 18);
  assert.equal(record.data.server, true);
  assert.equal(record.name, "Server Hero");
  assert.equal(record.dirty, true);
  assert.equal((await store.listOps({ characterId: "c1" })).length, 1);
  assert.deepEqual(await store.getMeta(META.conflicts), []);
  assert.deepEqual(await store.getMeta(META.blocked), []);
  assert.deepEqual(await store.getMeta(META.remote), ["c1"]);
  assert.equal(await store.getMeta(META.pushBatch), null);
  assert.deepEqual(await store.getMeta("sync.base.c1"), { version: 6, data: sheet(9, { server: true }) });
});

test("W3a: theirs on a client conflict drops the local operations and takes the server data", async () => {
  const { store, decisions } = setup();
  await seedClientConflict(store);
  await decisions.resolve("c1", "theirs");
  const record = await store.getCharacter("c1");
  assert.equal(record.baseVersion, 6);
  assert.equal(record.data.combat.hp.current, 9);
  assert.equal(record.dirty, false);
  assert.deepEqual(await store.listOps({ characterId: "c1" }), []);
  assert.deepEqual(await store.getMeta(META.remote), ["c1"]);
  assert.deepEqual(await store.getMeta(META.conflicts), []);
});

test("W3a: mine on a conflict marks a character as diverged when an operation no longer applies", async () => {
  const { store, decisions, rejected } = setup();
  await seedClientConflict(store);
  const record = await store.getCharacter("c1");
  await store.commitLocalChange(record, {
    characterId: "c1",
    baseVersion: 5,
    patch: patch("/missing/field", 1),
    opId: "op-2"
  });
  await decisions.resolve("c1", "mine");
  assert.deepEqual(rejected.map((entry) => entry.opId), ["op-2"]);
  assert.deepEqual(await store.getMeta(META.diverged), [{ characterId: "c1", clientKey: "hero" }]);
  assert.equal((await store.listOps({ characterId: "c1" })).length, 1);
});

test("W3a: a duplicate is listed with the critical fields that differ", async () => {
  const { store, decisions } = setup();
  await seedDuplicate(store);
  const [item] = await decisions.list();
  assert.equal(item.kind, "duplicate");
  assert.equal(item.characterId, "local");
  assert.equal(item.needsConfirm, true);
  assert.equal(item.autoChoice, null);
  assert.deepEqual(item.fields, [{ path: HP, local: 12, server: 20 }]);
});

test("W3a: an identical duplicate is settled with theirs", async () => {
  const { store, decisions } = setup();
  await seedDuplicate(store, { local: sheet(), server: sheet() });
  const [item] = await decisions.list();
  assert.equal(item.autoChoice, "theirs");
  assert.equal(item.needsConfirm, false);
  await decisions.resolve("local", "theirs");
  assert.equal(await store.getCharacter("local"), undefined);
  assert.equal((await store.getCharacter("srv")).baseVersion, 4);
});

test("W3a: theirs on a duplicate replaces the local record with the server record", async () => {
  const { store, decisions } = setup();
  await seedDuplicate(store);
  assert.deepEqual(await decisions.resolve("local", "theirs"), { kind: "duplicate", choice: "theirs" });
  assert.equal(await store.getCharacter("local"), undefined);
  const record = await store.getCharacter("srv");
  assert.equal(record.clientKey, "hero");
  assert.equal(record.baseVersion, 4);
  assert.equal(record.data.combat.hp.current, 20);
  assert.deepEqual(await store.listOps(), []);
  assert.deepEqual(await store.getMeta(META.duplicates), []);
  assert.deepEqual(await store.getMeta(META.blocked), []);
  assert.deepEqual(await store.getMeta(META.remote), ["srv"]);
});

test("W3a: mine on a duplicate queues the local sheet as a patch over the server record", async () => {
  const { store, decisions } = setup();
  await seedDuplicate(store);
  await decisions.resolve("local", "mine");
  assert.equal(await store.getCharacter("local"), undefined);
  const record = await store.getCharacter("srv");
  assert.equal(record.baseVersion, 4);
  assert.equal(record.dirty, true);
  assert.equal(record.data.combat.hp.current, 12);
  const ops = await store.listOps({ characterId: "srv" });
  assert.equal(ops.length, 1);
  assert.equal(ops[0].baseVersion, 4);
  assert.deepEqual(ops[0].patch, patch(HP, 12));
  assert.deepEqual(await store.getMeta(META.remote, []), []);
  assert.deepEqual(await store.getMeta("sync.base.srv"), { version: 4, data: sheet(20) });
});

test("W3a: mine on a duplicate that cannot be turned into a patch changes nothing", async () => {
  const { store, decisions } = setup();
  const groups = Object.fromEntries(Array.from({ length: 300 }, (_, index) => [`group${index}`, { v: index }]));
  await seedDuplicate(store, { local: sheet(12, groups), server: sheet(20) });
  await assert.rejects(() => decisions.resolve("local", "mine"), RangeError);
  assert.ok(await store.getCharacter("local"));
  assert.equal(await store.getCharacter("srv"), undefined);
  assert.equal((await store.getMeta(META.duplicates)).length, 1);
  assert.deepEqual(await store.getMeta(META.blocked), ["local"]);
});

test("W3a: a duplicate whose local record is gone is dropped", async () => {
  const { store, decisions } = setup();
  await seedDuplicate(store);
  await store.removeCharacter("local");
  assert.deepEqual(await decisions.list(), []);
  await decisions.resolve("local", "mine");
  assert.deepEqual(await store.getMeta(META.duplicates), []);
  assert.deepEqual(await store.getMeta(META.blocked), []);
});

async function seedDiverged(store, { ui = sheet(12), server = sheet(20), withBaseline = true } = {}) {
  await seedUploaded(store, { base: 6, data: server });
  await store.setMeta(META.diverged, [{ characterId: "c1", clientKey: "hero" }]);
  if (withBaseline) await store.setMeta("bridge.baseline.hero", ui);
}

test("W3a: a diverged character is listed with the fields that differ from the baseline", async () => {
  const { store, decisions } = setup();
  await seedDiverged(store);
  const [item] = await decisions.list();
  assert.equal(item.kind, "diverged");
  assert.equal(item.needsConfirm, true);
  assert.deepEqual(item.fields, [{ path: HP, local: 12, server: 20 }]);
});

test("W3a: a diverged character that already matches the baseline is settled with theirs", async () => {
  const { store, decisions } = setup();
  await seedDiverged(store, { ui: sheet(20), server: sheet(20) });
  const [item] = await decisions.list();
  assert.equal(item.autoChoice, "theirs");
  assert.equal(item.needsConfirm, false);
});

test("W3a: a diverged character without a baseline needs a confirmation and cannot keep mine", async () => {
  const { store, decisions } = setup();
  await seedDiverged(store, { withBaseline: false });
  const [item] = await decisions.list();
  assert.deepEqual(item.fields, []);
  assert.equal(item.needsConfirm, true);
  await assert.rejects(() => decisions.resolve("c1", "mine"), /not known/);
  assert.equal((await store.getMeta(META.diverged)).length, 1);
});

test("W3a: theirs on a diverged character marks the server data for the screen", async () => {
  const { store, decisions } = setup();
  await seedDiverged(store);
  assert.deepEqual(await decisions.resolve("c1", "theirs"), { kind: "diverged", choice: "theirs" });
  assert.deepEqual(await store.getMeta(META.remote), ["c1"]);
  assert.deepEqual(await store.getMeta(META.diverged), []);
});

test("W3a: mine on a diverged character queues the baseline as a patch", async () => {
  const { store, decisions } = setup();
  await seedDiverged(store);
  await decisions.resolve("c1", "mine");
  const ops = await store.listOps({ characterId: "c1" });
  assert.equal(ops.length, 1);
  assert.equal(ops[0].baseVersion, 6);
  assert.deepEqual(ops[0].patch, patch(HP, 12));
  assert.deepEqual(await store.getMeta(META.diverged), []);
  assert.deepEqual(await store.getMeta(META.remote, []), []);
});

test("W3a: resolve validates the choice and returns null when nothing is pending", async () => {
  const { decisions } = setup();
  await assert.rejects(() => decisions.resolve("c1", "both"), TypeError);
  assert.equal(await decisions.resolve("c1", "mine"), null);
});
