import { IMPORT_SKIP_META } from "./account.js";
import { toSheetData } from "./diff-patch.js";
import { PatchError, applyPatch } from "./json-patch.js";
import { BASELINE_PREFIX, META } from "./meta.js";
import { acknowledgeRemote } from "./remote.js";
import { sameSheet } from "./sheet-utils.js";

export const IMPORT_EVENT = Object.freeze({
  kind: "local-import",
  persistenceResult: Object.freeze({ ok: true })
});

async function sheetWithOps(store, record) {
  let sheet = record.data;
  for (const op of await store.listOps({ characterId: record.id })) {
    try {
      sheet = applyPatch(sheet, op.patch);
    } catch (error) {
      if (!(error instanceof PatchError)) throw error;
    }
  }
  return sheet;
}

async function flagDivergence(store, record, data) {
  await store.setMeta(`${BASELINE_PREFIX}${record.clientKey}`, data);
  const diverged = (await store.getMeta(META.diverged, [])).filter(
    (entry) => entry.characterId !== record.id
  );
  diverged.push({ characterId: record.id, clientKey: record.clientKey });
  await store.setMeta(META.diverged, diverged);
  await acknowledgeRemote(store, record.id);
}

export function createLocalImporter({ store, bridge, listSheets }) {
  if (!store) throw new TypeError("store is required");
  if (!bridge) throw new TypeError("bridge is required");
  if (typeof listSheets !== "function") throw new TypeError("listSheets is required");

  async function importOne(sheet, summary) {
    const clientKey = sheet?.state?.profile?.id;
    if (typeof clientKey !== "string" || clientKey === "") {
      summary.skipped += 1;
      return;
    }
    const records = await store.listCharacters();
    const record = records.find((candidate) => candidate.clientKey === clientKey);
    if (!record) {
      await bridge.handle(sheet.state, IMPORT_EVENT);
      summary.created += 1;
      return;
    }
    const baseline = await store.getMeta(`${BASELINE_PREFIX}${clientKey}`, null);
    if (baseline !== null) {
      summary.unchanged += 1;
      return;
    }
    const data = toSheetData(sheet.state);
    if (record.baseVersion > 0 && !sameSheet(await sheetWithOps(store, record), data)) {
      await flagDivergence(store, record, data);
      summary.diverged += 1;
      return;
    }
    await bridge.handle(sheet.state, IMPORT_EVENT);
    summary.unchanged += 1;
  }

  return {
    async run() {
      const summary = {
        created: 0,
        unchanged: 0,
        diverged: 0,
        skipped: 0,
        unavailable: false,
        declined: false
      };
      if (await store.getMeta(IMPORT_SKIP_META, false)) {
        summary.declined = true;
        return summary;
      }
      const listed = await listSheets();
      summary.skipped += listed.skipped?.length ?? 0;
      summary.unavailable = Boolean(listed.unavailable);
      for (const sheet of listed.sheets ?? []) await importOne(sheet, summary);
      await bridge.idle();
      return summary;
    }
  };
}
