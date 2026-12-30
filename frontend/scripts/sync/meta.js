export const META = Object.freeze({
  cursor: "sync.cursor",
  pushBatch: "sync.pushBatch",
  blocked: "sync.blocked",
  stale: "sync.stale",
  conflicts: "sync.conflicts",
  rejected: "sync.rejected",
  deviceId: "sync.deviceId",
  remote: "sync.remote",
  duplicates: "sync.duplicates",
  diverged: "sync.diverged"
});

export const BASELINE_PREFIX = "bridge.baseline.";

export function baseKey(characterId) {
  return `sync.base.${characterId}`;
}
