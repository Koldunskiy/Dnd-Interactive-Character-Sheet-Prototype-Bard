import { criticalConflicts, diffPaths, isCritical } from "./critical-paths.js";
import { buildPatch } from "./diff-patch.js";
import { PatchError, applyPatch } from "./json-patch.js";
import { BASELINE_PREFIX, META, baseKey } from "./meta.js";
import { sameSheet, valueAt } from "./sheet-utils.js";

export const MAX_FIELDS = 6;

export async function writeBase(store, characterId, version, data) {
  await store.setMeta(baseKey(characterId), { version, data });
}

export async function readBase(store, characterId, version) {
  const entry = await store.getMeta(baseKey(characterId), null);
  return entry && entry.version === version ? entry : null;
}

export async function dropBase(store, characterId) {
  await store.setMeta(baseKey(characterId), null);
}

export function lastOpValue(ops, path) {
  let value;
  for (const op of ops) {
    for (const entry of op.patch) {
      if (entry.path === path) value = entry.op === "remove" ? undefined : entry.value;
    }
  }
  return value;
}

export function findConflicts(baseData, serverData, ops) {
  const serverPaths = diffPaths(baseData, serverData);
  if (serverPaths.length === 0) return [];
  const patchPaths = ops.flatMap((op) => op.patch.map((entry) => entry.path));
  return [...new Set(criticalConflicts(patchPaths, serverPaths))]
    .filter((path) => !sameSheet(lastOpValue(ops, path), valueAt(serverData, path)))
    .map((path) => ({ path, server_value: valueAt(serverData, path) }));
}

function localSheetOf(record, ops) {
  let sheet = record.data;
  for (const op of ops) {
    try {
      sheet = applyPatch(sheet, op.patch);
    } catch (error) {
      if (!(error instanceof PatchError)) throw error;
    }
  }
  return sheet;
}

function criticalFields(serverSheet, localSheet) {
  const paths = diffPaths(serverSheet, localSheet).filter((path) => isCritical(path));
  return {
    fields: paths.slice(0, MAX_FIELDS).map((path) => ({
      path,
      local: valueAt(localSheet, path),
      server: valueAt(serverSheet, path)
    })),
    moreFields: Math.max(0, paths.length - MAX_FIELDS)
  };
}

export function createDecisions({ store, rejectOp }) {
  async function readSet(key) {
    return new Set(await store.getMeta(key, []));
  }

  async function addToSet(key, value) {
    const set = await readSet(key);
    set.add(value);
    await store.setMeta(key, [...set]);
  }

  async function dropEntry(key, characterId) {
    const list = await store.getMeta(key, []);
    await store.setMeta(
      key,
      list.filter((entry) => entry.characterId !== characterId)
    );
  }

  async function unblockIfClear(characterId) {
    const conflicts = await store.getMeta(META.conflicts, []);
    const duplicates = await store.getMeta(META.duplicates, []);
    if (
      conflicts.some((entry) => entry.characterId === characterId) ||
      duplicates.some((entry) => entry.characterId === characterId)
    ) {
      return;
    }
    const blocked = await readSet(META.blocked);
    if (blocked.delete(characterId)) await store.setMeta(META.blocked, [...blocked]);
  }

  async function list() {
    const out = [];
    for (const entry of await store.getMeta(META.conflicts, [])) {
      const record = await store.getCharacter(entry.characterId);
      if (!record) continue;
      const ops = await store.listOps({ characterId: entry.characterId });
      const all = (entry.conflicts ?? []).map(({ path, server_value: server }) => ({
        path,
        local: lastOpValue(ops, path),
        server
      }));
      out.push({
        kind: "conflict",
        characterId: entry.characterId,
        clientKey: record.clientKey ?? null,
        pendingCount: ops.length,
        needsConfirm: ops.length > 0,
        autoChoice:
          all.length > 0 && all.every((field) => sameSheet(field.local, field.server))
            ? "mine"
            : null,
        fields: all.slice(0, MAX_FIELDS),
        moreFields: Math.max(0, all.length - MAX_FIELDS)
      });
    }
    for (const entry of await store.getMeta(META.duplicates, [])) {
      const local = await store.getCharacter(entry.characterId);
      if (!local) continue;
      const ops = await store.listOps({ characterId: entry.characterId });
      const same = sameSheet(local.data, entry.serverData);
      out.push({
        kind: "duplicate",
        characterId: entry.characterId,
        clientKey: entry.clientKey ?? local.clientKey ?? null,
        pendingCount: ops.length,
        needsConfirm: !same,
        autoChoice: same ? "theirs" : null,
        ...criticalFields(entry.serverData, local.data)
      });
    }
    for (const entry of await store.getMeta(META.diverged, [])) {
      const record = await store.getCharacter(entry.characterId);
      if (!record) continue;
      const clientKey = entry.clientKey ?? record.clientKey ?? null;
      const baseline = await store.getMeta(`${BASELINE_PREFIX}${clientKey}`, null);
      const ops = await store.listOps({ characterId: entry.characterId });
      const same = baseline !== null && sameSheet(baseline, localSheetOf(record, ops));
      out.push({
        kind: "diverged",
        characterId: entry.characterId,
        clientKey,
        pendingCount: ops.length,
        needsConfirm: !same,
        autoChoice: same ? "theirs" : null,
        ...(baseline === null
          ? { fields: [], moreFields: 0 }
          : criticalFields(localSheetOf(record, ops), baseline))
      });
    }
    return out;
  }

  async function resolveClientConflict(entry, choice) {
    const characterId = entry.characterId;
    const record = await store.getCharacter(characterId);
    const ops = await store.listOps({ characterId });
    let data = entry.serverData;
    let remaining = 0;
    const failed = [];
    if (choice === "mine") {
      for (const op of ops) {
        try {
          data = applyPatch(data, op.patch);
          remaining += 1;
        } catch (error) {
          if (!(error instanceof PatchError)) throw error;
          failed.push(op);
        }
      }
    }
    if (record) {
      if (choice === "theirs") await store.removeOps(ops.map((op) => op.opId));
      for (const op of failed) {
        await rejectOp(op, { code: "rebase_failed", message: "operation no longer applies" });
      }
      await store.putCharacter({
        ...record,
        name: entry.serverName || record.name,
        schemaVersion: entry.serverSchemaVersion ?? record.schemaVersion,
        data,
        baseVersion: entry.serverVersion,
        dirty: remaining > 0
      });
      await writeBase(store, characterId, entry.serverVersion, entry.serverData);
      await addToSet(META.remote, characterId);
      if (failed.length > 0) {
        await dropEntry(META.diverged, characterId);
        const list = await store.getMeta(META.diverged, []);
        list.push({ characterId, clientKey: record.clientKey ?? null });
        await store.setMeta(META.diverged, list);
      }
    }
    await store.setMeta(META.pushBatch, null);
    await dropEntry(META.conflicts, characterId);
    await unblockIfClear(characterId);
  }

  async function resolveDuplicate(entry, choice) {
    const local = await store.getCharacter(entry.characterId);
    if (!local) {
      await dropEntry(META.duplicates, entry.characterId);
      await unblockIfClear(entry.characterId);
      return;
    }
    const server = {
      id: entry.serverId,
      clientKey: entry.clientKey ?? local.clientKey ?? null,
      name: entry.serverName || local.name,
      schemaVersion: entry.serverSchemaVersion ?? local.schemaVersion,
      data: entry.serverData,
      baseVersion: entry.serverVersion,
      dirty: false
    };
    const patch = choice === "mine" ? buildPatch(entry.serverData, local.data) : [];
    await store.removeCharacter(local.id);
    if (patch.length > 0) {
      await store.commitLocalChange(
        { ...server, data: local.data },
        { characterId: server.id, baseVersion: server.baseVersion, patch }
      );
    } else {
      await store.putCharacter(server);
    }
    await writeBase(store, server.id, server.baseVersion, entry.serverData);
    if (choice === "theirs") await addToSet(META.remote, server.id);
    await store.setMeta(META.pushBatch, null);
    await dropEntry(META.duplicates, local.id);
    await unblockIfClear(local.id);
  }

  async function resolveDiverged(entry, choice) {
    const record = await store.getCharacter(entry.characterId);
    if (!record) {
      await dropEntry(META.diverged, entry.characterId);
      return;
    }
    if (choice === "theirs") {
      await addToSet(META.remote, record.id);
    } else {
      const clientKey = entry.clientKey ?? record.clientKey ?? null;
      const baseline = await store.getMeta(`${BASELINE_PREFIX}${clientKey}`, null);
      if (baseline === null) throw new Error("the local sheet is not known yet");
      const ops = await store.listOps({ characterId: record.id });
      const patch = buildPatch(localSheetOf(record, ops), baseline);
      if (patch.length > 0) {
        await store.commitLocalChange(
          { ...record, data: baseline },
          { characterId: record.id, baseVersion: record.baseVersion, patch }
        );
      }
    }
    await dropEntry(META.diverged, record.id);
  }

  async function resolve(characterId, choice) {
    if (choice !== "mine" && choice !== "theirs") {
      throw new TypeError("choice must be mine or theirs");
    }
    const conflict = (await store.getMeta(META.conflicts, [])).find(
      (entry) => entry.characterId === characterId && entry.serverData !== undefined
    );
    if (conflict) {
      await resolveClientConflict(conflict, choice);
      return { kind: "conflict", choice };
    }
    const duplicate = (await store.getMeta(META.duplicates, [])).find(
      (entry) => entry.characterId === characterId
    );
    if (duplicate) {
      await resolveDuplicate(duplicate, choice);
      return { kind: "duplicate", choice };
    }
    const diverged = (await store.getMeta(META.diverged, [])).find(
      (entry) => entry.characterId === characterId
    );
    if (diverged) {
      await resolveDiverged(diverged, choice);
      return { kind: "diverged", choice };
    }
    return null;
  }

  return { list, resolve };
}
