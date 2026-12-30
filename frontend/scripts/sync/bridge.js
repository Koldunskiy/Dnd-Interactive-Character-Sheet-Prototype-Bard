import { createApiClient } from "../api/client.js";
import { resolveApiBaseUrl } from "../api/config.js";
import { ConfigError } from "../api/errors.js";
import { createTokenStore } from "../api/token-store.js";
import { createAccountController } from "./account.js";
import { buildPatch, toSheetData } from "./diff-patch.js";
import { createSyncEngine, getOrCreateDeviceId } from "./engine.js";
import { createLocalImporter } from "./import-local.js";
import { openLocalStore } from "./local-store.js";
import { listLocalSheets } from "./local-sheets.js";
import { BASELINE_PREFIX } from "./meta.js";
import { bindWakeEvents } from "./wake.js";

export const SYNC_ENABLED = true;
export const SYNC_DELAY_MS = 1500;

function schemaVersionOf(state) {
  return Number.isInteger(state.schemaVersion) && state.schemaVersion >= 1
    ? state.schemaVersion
    : 1;
}

export function createSyncBridge({
  store,
  randomId = () => globalThis.crypto.randomUUID(),
  onQueued = () => {},
  onError = () => {}
}) {
  if (!store) throw new TypeError("store is required");
  const chains = new Map();

  async function findRecord(clientKey) {
    const records = await store.listCharacters();
    return records.find((record) => record.clientKey === clientKey) ?? null;
  }

  async function adoptRemote(state) {
    await store.setMeta(`${BASELINE_PREFIX}${state.profile.id}`, toSheetData(state));
  }

  async function mirror(state) {
    const clientKey = state.profile.id;
    const data = toSheetData(state);
    const baselineKey = `${BASELINE_PREFIX}${clientKey}`;
    const record = await findRecord(clientKey);
    if (!record) {
      await store.putCharacter({
        id: randomId(),
        clientKey,
        name: state.profile.name || clientKey,
        schemaVersion: schemaVersionOf(state),
        data,
        baseVersion: 0,
        dirty: true
      });
      await store.setMeta(baselineKey, data);
      onQueued();
      return;
    }
    const baseline = await store.getMeta(baselineKey, null);
    if (baseline === null) {
      await store.setMeta(baselineKey, data);
      return;
    }
    const patch = buildPatch(baseline, data);
    if (patch.length === 0) return;
    const notUploaded = record.baseVersion === 0;
    await store.commitLocalChange(notUploaded ? { ...record, data } : record, {
      characterId: record.id,
      baseVersion: record.baseVersion,
      patch
    });
    await store.setMeta(baselineKey, data);
    onQueued();
  }

  function handle(state, metadata = null) {
    try {
      const clientKey = state?.profile?.id;
      if (typeof clientKey !== "string" || clientKey === "") return Promise.resolve();
      const remote = metadata?.kind === "remote-apply";
      if (!remote && metadata?.persistenceResult?.ok === false) return Promise.resolve();
      const snapshot = structuredClone(state);
      const previous = chains.get(clientKey) ?? Promise.resolve();
      const next = previous
        .then(() => (remote ? adoptRemote(snapshot) : mirror(snapshot)))
        .catch(onError);
      chains.set(clientKey, next);
      return next;
    } catch (error) {
      onError(error);
      return Promise.resolve();
    }
  }

  return {
    handle,
    idle: () => Promise.all([...chains.values()]).then(() => undefined)
  };
}

export async function startSync({
  enabled = SYNC_ENABLED,
  hostname = globalThis.location?.hostname,
  subscribeToState,
  openStore = () => openLocalStore(),
  tokenStore = createTokenStore(),
  fetchImpl,
  setTimer = (callback, delay) => globalThis.setTimeout(callback, delay),
  clearTimer = (id) => globalThis.clearTimeout(id),
  confirmUserSwitch = async () => false,
  restoreSession = true,
  listSheets = listLocalSheets,
  bindWake = bindWakeEvents,
  onSynced = () => {},
  onError = () => {}
} = {}) {
  if (!enabled) return { status: "disabled", reason: "flag-off" };
  if (typeof subscribeToState !== "function") {
    throw new TypeError("subscribeToState is required");
  }
  if (typeof hostname !== "string" || hostname === "") {
    return { status: "disabled", reason: "no-hostname" };
  }
  let baseUrl;
  try {
    baseUrl = resolveApiBaseUrl(hostname);
  } catch (error) {
    if (error instanceof ConfigError) return { status: "disabled", reason: "no-api-url" };
    throw error;
  }
  const store = await openStore();
  let account = null;
  const api = createApiClient({
    baseUrl,
    tokenStore,
    clientKind: "web",
    fetchImpl,
    onAuthLost: () => account?.handleAuthLost()
  });
  const deviceId = await getOrCreateDeviceId(store);
  let importer = null;
  let importDone = false;

  async function runLocalImport() {
    if (importDone || importer === null) return;
    try {
      await importer.run();
      importDone = true;
    } catch (error) {
      onError(error);
    }
  }

  const engine = createSyncEngine({ api, store, deviceId, beforeSync: runLocalImport });
  let timer = null;

  function cancelSync() {
    if (timer === null) return;
    clearTimer(timer);
    timer = null;
  }

  function requestSync() {
    if (!tokenStore.getAccessToken() || timer !== null) return;
    timer = setTimer(() => {
      timer = null;
      if (!tokenStore.getAccessToken()) return;
      engine
        .sync()
        .then((summary) => onSynced(summary))
        .catch(onError);
    }, SYNC_DELAY_MS);
  }

  const bridge = createSyncBridge({ store, onQueued: requestSync, onError });
  importer = createLocalImporter({ store, bridge, listSheets });
  account = createAccountController({ api, tokenStore, store, confirmUserSwitch });
  const unsubscribeAccount = account.subscribe((accountState) => {
    if (accountState.status === "signed-in") requestSync();
    else cancelSync();
  });
  const unsubscribe = subscribeToState((state, metadata) => {
    bridge.handle(state, metadata);
  });
  const unbindWake = bindWake({ onWake: () => requestSync() });
  if (restoreSession) account.restore().catch(onError);
  return {
    status: "running",
    api,
    engine,
    store,
    tokenStore,
    bridge,
    account,
    stop() {
      unsubscribe?.();
      unsubscribeAccount();
      unbindWake?.();
      cancelSync();
      store.close?.();
    }
  };
}
