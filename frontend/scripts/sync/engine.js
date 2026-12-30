import { ApiError, NetworkError, TimeoutError } from "../api/errors.js";
import { createDecisions, dropBase, findConflicts, readBase, writeBase } from "./decisions.js";
import { applyPatch, PatchError } from "./json-patch.js";
import { META } from "./meta.js";

export { META };

export const BATCH_LIMIT = 100;
export const PULL_LIMIT = 200;
export const BACKOFF_BASE_MS = 1000;
export const BACKOFF_MAX_MS = 60000;
export const BACKOFF_JITTER = 0.2;
export const REJECTED_HISTORY = 50;

export function backoffDelay(attempt, random = Math.random) {
  const base = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** attempt);
  const jitter = 1 + (random() * 2 - 1) * BACKOFF_JITTER;
  return Math.round(base * jitter);
}

export function isRetryable(error) {
  if (error instanceof NetworkError || error instanceof TimeoutError) return true;
  if (error instanceof ApiError) {
    return (
      error.status >= 500 ||
      error.status === 429 ||
      (error.status === 409 && error.code === "in_progress")
    );
  }
  return false;
}

export async function getOrCreateDeviceId(store, randomId = () => globalThis.crypto.randomUUID()) {
  const existing = await store.getMeta(META.deviceId, null);
  if (existing) return existing;
  const created = randomId();
  await store.setMeta(META.deviceId, created);
  return created;
}

export function createSyncEngine({
  api,
  store,
  deviceId,
  randomId = () => globalThis.crypto.randomUUID(),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  random = Math.random,
  maxAttempts = 6,
  onEvent = () => {},
  beforeSync = async () => {}
}) {
  if (!api) throw new TypeError("api is required");
  if (!store) throw new TypeError("store is required");
  if (typeof deviceId !== "string" || deviceId === "") {
    throw new TypeError("deviceId is required");
  }
  if (typeof beforeSync !== "function") throw new TypeError("beforeSync must be a function");
  let running = null;

  async function withRetry(work) {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await work();
      } catch (error) {
        if (!isRetryable(error) || attempt + 1 >= maxAttempts) throw error;
        await sleep(backoffDelay(attempt, random));
      }
    }
  }

  async function readSet(key) {
    return new Set(await store.getMeta(key, []));
  }

  async function writeSet(key, set) {
    await store.setMeta(key, [...set]);
  }

  async function addToSet(key, value) {
    const set = await readSet(key);
    set.add(value);
    await writeSet(key, set);
  }

  async function replaceEntry(key, characterId, entry) {
    const list = (await store.getMeta(key, [])).filter((item) => item.characterId !== characterId);
    if (entry) list.push(entry);
    await store.setMeta(key, list);
  }

  async function markDuplicate(localRecord, item) {
    await replaceEntry(META.duplicates, localRecord.id, {
      characterId: localRecord.id,
      serverId: item.id,
      clientKey: item.client_key,
      serverVersion: item.version,
      serverName: item.name ?? "",
      serverSchemaVersion: item.schema_version ?? 1,
      serverData: item.data
    });
    await addToSet(META.blocked, localRecord.id);
  }

  async function recordRejected(entry) {
    const list = await store.getMeta(META.rejected, []);
    list.push({ ...entry, at: Date.now() });
    await store.setMeta(META.rejected, list.slice(-REJECTED_HISTORY));
    onEvent({ type: "rejected", ...entry });
  }

  async function rejectOp(op, error) {
    await store.removeOps([op.opId]);
    await recordRejected({ opId: op.opId, characterId: op.characterId, error });
  }

  async function recordClientConflict(existing, item, pending, found) {
    const conflicts = (await store.getMeta(META.conflicts, [])).filter(
      (entry) => entry.characterId !== item.id
    );
    const conflict = {
      opId: pending[0].opId,
      characterId: item.id,
      serverVersion: item.version,
      conflicts: found,
      serverData: item.data,
      serverName: item.name ?? existing.name,
      serverSchemaVersion: item.schema_version ?? existing.schemaVersion
    };
    conflicts.push(conflict);
    await store.setMeta(META.conflicts, conflicts);
    await addToSet(META.blocked, item.id);
    onEvent({
      type: "conflict",
      opId: conflict.opId,
      characterId: item.id,
      serverVersion: item.version,
      conflicts: found
    });
  }

  async function clearClientConflict(characterId) {
    const conflicts = await store.getMeta(META.conflicts, []);
    const entry = conflicts.find(
      (candidate) => candidate.characterId === characterId && candidate.serverData !== undefined
    );
    if (!entry) return;
    await store.setMeta(
      META.conflicts,
      conflicts.filter((candidate) => candidate !== entry)
    );
    const blocked = await readSet(META.blocked);
    if (blocked.delete(characterId)) await writeSet(META.blocked, blocked);
  }

  async function advanceBase(change, op, result) {
    const base = await readBase(store, change.character_id, change.base_version);
    if (!base) return;
    if (!op || result.rebased || result.replayed) {
      await dropBase(store, change.character_id);
      return;
    }
    try {
      await writeBase(store, change.character_id, result.version, applyPatch(base.data, op.patch));
    } catch (error) {
      if (!(error instanceof PatchError)) throw error;
      await dropBase(store, change.character_id);
    }
  }

  async function handleResult(change, result, summary) {
    const ops = await store.listOps({ characterId: change.character_id });
    const op = ops.find((candidate) => candidate.opId === change.op_id);
    if (result.status === "applied") {
      await advanceBase(change, op, result);
      if (op) await store.removeOps([op.opId]);
      const record = await store.getCharacter(change.character_id);
      if (record) {
        const remaining = ops.filter((candidate) => candidate.opId !== change.op_id).length;
        await store.putCharacter({
          ...record,
          baseVersion: result.version,
          dirty: remaining > 0
        });
      }
      if (result.rebased) {
        const stale = await readSet(META.stale);
        stale.add(change.character_id);
        await writeSet(META.stale, stale);
        summary.needsPull = true;
      }
      summary.pushed += 1;
      return;
    }
    if (result.status === "conflict") {
      const blocked = await readSet(META.blocked);
      blocked.add(change.character_id);
      await writeSet(META.blocked, blocked);
      const conflicts = (await store.getMeta(META.conflicts, [])).filter(
        (entry) => entry.characterId !== change.character_id
      );
      const conflict = {
        opId: change.op_id,
        characterId: change.character_id,
        serverVersion: result.version,
        conflicts: result.conflicts ?? []
      };
      conflicts.push(conflict);
      await store.setMeta(META.conflicts, conflicts);
      summary.conflicts += 1;
      onEvent({ type: "conflict", ...conflict });
      return;
    }
    summary.rejected += 1;
    if (op) await rejectOp(op, result.error ?? { code: "rejected", message: "rejected" });
  }

  async function dropMissingCharacterOp(op, summary) {
    summary.rejected += 1;
    await rejectOp(op, { code: "character_missing", message: "local character is missing" });
  }

  async function buildBatch(summary) {
    const blocked = await readSet(META.blocked);
    const stale = await readSet(META.stale);
    const ops = await store.listOps();
    const firstByCharacter = new Map();
    for (const op of ops) {
      if (blocked.has(op.characterId) || stale.has(op.characterId)) continue;
      if (firstByCharacter.has(op.characterId)) continue;
      const local = await store.getCharacter(op.characterId);
      if (local && local.baseVersion === 0) continue;
      firstByCharacter.set(op.characterId, op);
      if (firstByCharacter.size >= BATCH_LIMIT) break;
    }
    const changes = [];
    let dropped = 0;
    for (const op of firstByCharacter.values()) {
      const record = await store.getCharacter(op.characterId);
      if (!record) {
        await dropMissingCharacterOp(op, summary);
        dropped += 1;
        continue;
      }
      changes.push({
        op_id: op.opId,
        character_id: op.characterId,
        base_version: record.baseVersion,
        patch: op.patch
      });
    }
    return { changes, dropped };
  }

  async function loadPersistedBatch() {
    const batch = await store.getMeta(META.pushBatch, null);
    if (!batch) return null;
    const ops = await store.listOps();
    const known = new Set(ops.map((op) => op.opId));
    if (batch.changes.every((change) => known.has(change.op_id))) return batch;
    await store.setMeta(META.pushBatch, null);
    return null;
  }

  async function uploadLocalCharacters(summary) {
    const blocked = await readSet(META.blocked);
    for (const record of await store.listCharacters()) {
      if (record.baseVersion !== 0 || record.deleted || blocked.has(record.id)) continue;
      try {
        const created = await withRetry(() =>
          api.post("/characters", {
            id: record.id,
            client_key: record.clientKey ?? undefined,
            name: record.name || record.id,
            schema_version: record.schemaVersion,
            data: record.data
          })
        );
        const ops = await store.listOps({ characterId: record.id });
        await store.removeOps(ops.map((op) => op.opId));
        await store.putCharacter({ ...record, baseVersion: created.version, dirty: false });
        await writeBase(store, record.id, created.version, record.data);
        summary.uploaded += 1;
      } catch (error) {
        if (error instanceof ApiError && (error.status === 409 || error.status === 422)) {
          blocked.add(record.id);
          await writeSet(META.blocked, blocked);
          await recordRejected({
            opId: null,
            characterId: record.id,
            error: { code: error.code, message: error.message }
          });
          summary.rejected += 1;
          continue;
        }
        throw error;
      }
    }
  }

  async function pushRound(summary) {
    let batch = await loadPersistedBatch();
    if (!batch) {
      const { changes, dropped } = await buildBatch(summary);
      if (changes.length === 0) return { progressed: dropped > 0 };
      batch = { key: randomId(), changes };
      await store.setMeta(META.pushBatch, batch);
    }
    let response;
    try {
      response = await withRetry(() =>
        api.post(
          "/sync/push",
          { device_id: deviceId, changes: batch.changes },
          { idempotencyKey: batch.key }
        )
      );
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return { authLost: true };
      if (error instanceof ApiError && !isRetryable(error)) {
        const ops = await store.listOps();
        for (const change of batch.changes) {
          const op = ops.find((candidate) => candidate.opId === change.op_id);
          if (op) await rejectOp(op, { code: error.code, message: error.message });
          summary.rejected += 1;
        }
        await store.setMeta(META.pushBatch, null);
        return { progressed: true };
      }
      throw error;
    }
    const results = new Map((response.results ?? []).map((result) => [result.op_id, result]));
    for (const change of batch.changes) {
      const result = results.get(change.op_id);
      if (result) await handleResult(change, result, summary);
    }
    await store.setMeta(META.pushBatch, null);
    return { progressed: true };
  }

  async function applyPulled(item, summary) {
    const existing = await store.getCharacter(item.id);
    const stale = await readSet(META.stale);
    if (item.deleted) {
      if (existing) await store.removeCharacter(item.id);
      await dropBase(store, item.id);
      stale.delete(item.id);
      await writeSet(META.stale, stale);
      summary.pulled += 1;
      return;
    }
    if (existing && existing.baseVersion >= item.version && !stale.has(item.id)) return;
    const twin =
      !existing && typeof item.client_key === "string"
        ? (await store.listCharacters()).find(
            (record) => record.clientKey === item.client_key && record.id !== item.id
          )
        : undefined;
    if (twin) {
      await markDuplicate(twin, item);
      summary.pulled += 1;
      return;
    }
    const pending = existing ? await store.listOps({ characterId: item.id }) : [];
    if (existing && pending.length > 0 && !stale.has(item.id)) {
      const base = await readBase(store, item.id, existing.baseVersion);
      const found = base ? findConflicts(base.data, item.data, pending) : [];
      if (found.length > 0) {
        await recordClientConflict(existing, item, pending, found);
        summary.conflicts += 1;
        summary.pulled += 1;
        return;
      }
    }
    let data = item.data;
    let remaining = 0;
    let rebaseFailed = false;
    for (const op of pending) {
      try {
        data = applyPatch(data, op.patch);
        remaining += 1;
      } catch (error) {
        if (!(error instanceof PatchError)) throw error;
        rebaseFailed = true;
        summary.rejected += 1;
        await rejectOp(op, { code: "rebase_failed", message: error.message });
      }
    }
    await store.putCharacter({
      id: item.id,
      clientKey: item.client_key ?? null,
      name: item.name ?? existing?.name ?? "",
      schemaVersion: item.schema_version ?? 1,
      data,
      baseVersion: item.version,
      dirty: remaining > 0,
      deleted: false,
      updatedAt: Date.now()
    });
    stale.delete(item.id);
    await writeSet(META.stale, stale);
    await writeBase(store, item.id, item.version, item.data);
    await clearClientConflict(item.id);
    if (rebaseFailed) {
      await replaceEntry(META.diverged, item.id, {
        characterId: item.id,
        clientKey: item.client_key ?? null
      });
    } else {
      await replaceEntry(META.diverged, item.id, null);
      await addToSet(META.remote, item.id);
    }
    summary.pulled += 1;
  }

  async function pullAll(summary) {
    let cursor = await store.getMeta(META.cursor, 0);
    for (;;) {
      const page = await withRetry(() =>
        api.get("/sync/pull", { query: { cursor, limit: PULL_LIMIT } })
      );
      for (const item of page.items ?? []) await applyPulled(item, summary);
      const advanced = page.next_cursor > cursor;
      if (advanced) {
        cursor = page.next_cursor;
        await store.setMeta(META.cursor, cursor);
      }
      if (!page.has_more || !advanced) break;
    }
  }

  async function pushPending(summary) {
    for (let round = 0; round < 10000; round += 1) {
      summary.needsPull = false;
      const outcome = await pushRound(summary);
      if (outcome.authLost) return "auth_lost";
      if (!outcome.progressed) return "idle";
      if (summary.needsPull) await pullAll(summary);
    }
    return "idle";
  }

  async function syncOnce() {
    const summary = {
      status: "ok",
      uploaded: 0,
      pushed: 0,
      rejected: 0,
      conflicts: 0,
      pulled: 0,
      needsPull: false
    };
    try {
      await beforeSync();
      await pullAll(summary);
      await uploadLocalCharacters(summary);
      if ((await pushPending(summary)) === "auth_lost") summary.status = "auth_lost";
      else await pullAll(summary);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) summary.status = "auth_lost";
      else if (isRetryable(error)) summary.status = "offline";
      else throw error;
    }
    delete summary.needsPull;
    return summary;
  }

  async function resolveLegacyConflict(characterId, choice) {
    if (choice !== "mine" && choice !== "theirs") {
      throw new TypeError("choice must be mine or theirs");
    }
    const conflicts = await store.getMeta(META.conflicts, []);
    if (!conflicts.some((entry) => entry.characterId === characterId)) {
      throw new Error(`no conflict for character ${characterId}`);
    }
    if (choice === "theirs") {
      const ops = await store.listOps({ characterId });
      await store.removeOps(ops.map((op) => op.opId));
      await store.setMeta(META.pushBatch, null);
    }
    const stale = await readSet(META.stale);
    stale.add(characterId);
    await writeSet(META.stale, stale);
    const blocked = await readSet(META.blocked);
    blocked.delete(characterId);
    await writeSet(META.blocked, blocked);
    await store.setMeta(
      META.conflicts,
      conflicts.filter((entry) => entry.characterId !== characterId)
    );
  }

  const decisions = createDecisions({ store, rejectOp });

  return {
    sync() {
      if (!running) {
        running = syncOnce().finally(() => {
          running = null;
        });
      }
      return running;
    },

    resolveConflict(characterId, choice) {
      return resolveLegacyConflict(characterId, choice);
    },

    async resolve(characterId, choice) {
      if (choice !== "mine" && choice !== "theirs") {
        throw new TypeError("choice must be mine or theirs");
      }
      const conflicts = await store.getMeta(META.conflicts, []);
      if (
        conflicts.some(
          (entry) => entry.characterId === characterId && entry.serverData === undefined
        )
      ) {
        await resolveLegacyConflict(characterId, choice);
        return { kind: "conflict", choice };
      }
      const outcome = await decisions.resolve(characterId, choice);
      if (!outcome) throw new Error(`no decision for character ${characterId}`);
      return outcome;
    },

    getDecisions() {
      return decisions.list();
    },

    async getState() {
      return {
        pending: (await store.listOps()).length,
        conflicts: await store.getMeta(META.conflicts, []),
        rejected: await store.getMeta(META.rejected, []),
        cursor: await store.getMeta(META.cursor, 0),
        remote: await store.getMeta(META.remote, []),
        duplicates: await store.getMeta(META.duplicates, []),
        diverged: await store.getMeta(META.diverged, [])
      };
    }
  };
}
