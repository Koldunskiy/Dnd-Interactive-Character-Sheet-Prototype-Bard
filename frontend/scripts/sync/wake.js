export const WAKE_MIN_GAP_MS = 15000;

export function bindWakeEvents({
  doc = globalThis.document,
  win = globalThis.window,
  onWake,
  now = () => Date.now(),
  minGapMs = WAKE_MIN_GAP_MS
} = {}) {
  if (typeof onWake !== "function") throw new TypeError("onWake is required");
  let lastVisibleAt = null;

  function onVisibility() {
    if (doc.visibilityState !== "visible") return;
    const current = now();
    if (lastVisibleAt !== null && current - lastVisibleAt < minGapMs) return;
    lastVisibleAt = current;
    onWake("visible");
  }

  function onOnline() {
    onWake("online");
  }

  doc?.addEventListener?.("visibilitychange", onVisibility);
  win?.addEventListener?.("online", onOnline);
  return () => {
    doc?.removeEventListener?.("visibilitychange", onVisibility);
    win?.removeEventListener?.("online", onOnline);
  };
}
