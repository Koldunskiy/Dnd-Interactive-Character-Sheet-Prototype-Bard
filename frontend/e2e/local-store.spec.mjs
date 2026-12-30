import { test, expect } from "@playwright/test";

const MODULE = "/scripts/sync/local-store.js";

test("WAVE1-C1: characters, queue order and meta survive a reload; duplicate op ids roll back", async ({
  page
}) => {
  await page.goto("/index.html");
  const name = await page.evaluate(() => `aurelia-test-${crypto.randomUUID()}`);

  const firstRun = await page.evaluate(
    async ({ module, dbName }) => {
      const store = await (await import(module)).openLocalStore({ name: dbName });
      const base = { id: "c1", clientKey: "sara-velaris", name: "A", data: { hp: 1 }, baseVersion: 3 };
      await store.putCharacter(base);
      const first = await store.commitLocalChange(
        { ...base, data: { hp: 2 } },
        { characterId: "c1", baseVersion: 3, patch: [{ op: "replace", path: "/hp", value: 2 }] }
      );
      const second = await store.commitLocalChange(
        { ...base, data: { hp: 3 } },
        { characterId: "c1", baseVersion: 3, patch: [{ op: "replace", path: "/hp", value: 3 }] }
      );
      await store.setMeta("cursor", 41);
      store.close();
      return { first: first.op.opId, second: second.op.opId };
    },
    { module: MODULE, dbName: name }
  );

  await page.reload();

  const afterReload = await page.evaluate(
    async ({ module, dbName, ids }) => {
      const store = await (await import(module)).openLocalStore({ name: dbName });
      const character = await store.getCharacter("c1");
      const byKey = await store.getCharacterByClientKey("sara-velaris");
      const ops = await store.listOps({ characterId: "c1" });
      const cursor = await store.getMeta("cursor");
      const missing = await store.getMeta("absent", "fallback");

      let duplicateError = null;
      try {
        await store.commitLocalChange(
          { id: "c1", clientKey: "sara-velaris", name: "A", data: { hp: 99 }, baseVersion: 3 },
          {
            opId: ids.first,
            characterId: "c1",
            baseVersion: 3,
            patch: [{ op: "replace", path: "/hp", value: 99 }]
          }
        );
      } catch (error) {
        duplicateError = String(error.message);
      }
      const afterDuplicate = await store.getCharacter("c1");
      const opsAfterDuplicate = await store.listOps({ characterId: "c1" });

      await store.removeOps([ids.first]);
      const opsAfterAck = await store.listOps({ characterId: "c1" });

      await store.removeCharacter("c1");
      const gone = await store.getCharacter("c1");
      const opsAfterRemove = await store.listOps();
      store.close();
      await (await import(module)).deleteLocalStore({ name: dbName });
      return {
        hp: character.data.hp,
        dirty: character.dirty,
        byKeyId: byKey.id,
        opIds: ops.map((op) => op.opId),
        seqIncreasing: ops[0].seq < ops[1].seq,
        cursor,
        missing,
        duplicateError,
        hpAfterDuplicate: afterDuplicate.data.hp,
        opsAfterDuplicate: opsAfterDuplicate.length,
        opsAfterAck: opsAfterAck.map((op) => op.opId),
        gone: gone ?? null,
        opsAfterRemove: opsAfterRemove.length
      };
    },
    { module: MODULE, dbName: name, ids: firstRun }
  );

  expect(afterReload.hp).toBe(3);
  expect(afterReload.dirty).toBe(true);
  expect(afterReload.byKeyId).toBe("c1");
  expect(afterReload.opIds).toEqual([firstRun.first, firstRun.second]);
  expect(afterReload.seqIncreasing).toBe(true);
  expect(afterReload.cursor).toBe(41);
  expect(afterReload.missing).toBe("fallback");
  expect(afterReload.duplicateError).toContain("already queued");
  expect(afterReload.hpAfterDuplicate).toBe(3);
  expect(afterReload.opsAfterDuplicate).toBe(2);
  expect(afterReload.opsAfterAck).toEqual([firstRun.second]);
  expect(afterReload.gone).toBeNull();
  expect(afterReload.opsAfterRemove).toBe(0);
});

test("W2A: clearSyncData empties the store and keeps only the listed meta keys", async ({ page }) => {
  await page.goto("/index.html");
  const name = await page.evaluate(() => `aurelia-test-${crypto.randomUUID()}`);
  const result = await page.evaluate(
    async ({ module, dbName }) => {
      const { openLocalStore, deleteLocalStore } = await import(module);
      const store = await openLocalStore({ name: dbName });
      const base = { id: "c1", clientKey: "sara-velaris", name: "A", data: { hp: 1 }, baseVersion: 3 };
      await store.putCharacter(base);
      await store.commitLocalChange(
        { ...base, data: { hp: 2 } },
        { characterId: "c1", baseVersion: 3, patch: [{ op: "replace", path: "/hp", value: 2 }] }
      );
      await store.setMeta("sync.deviceId", "device-1");
      await store.setMeta("sync.cursor", 41);
      await store.clearSyncData({ keepMeta: ["sync.deviceId"] });
      const out = {
        characters: (await store.listCharacters({ includeDeleted: true })).length,
        ops: (await store.listOps()).length,
        device: await store.getMeta("sync.deviceId"),
        cursor: await store.getMeta("sync.cursor", "fallback")
      };
      store.close();
      await deleteLocalStore({ name: dbName });
      return out;
    },
    { module: MODULE, dbName: name }
  );
  expect(result).toEqual({ characters: 0, ops: 0, device: "device-1", cursor: "fallback" });
});
