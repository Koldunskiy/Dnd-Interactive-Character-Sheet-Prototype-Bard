export let session = null;
export const suspendedSessions = [];
export const endBattleRequests = new Set();
export const uncertainEndBattles = new Set();
export const appInstanceId = createId("workspace-app");

export function setSession(nextSession) {
  session = nextSession;
}

export function createId(prefix) {
  return globalThis.crypto?.randomUUID?.() ??
    `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
