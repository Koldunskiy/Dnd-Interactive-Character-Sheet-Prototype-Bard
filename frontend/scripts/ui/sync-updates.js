import { UPDATE_AVAILABLE_TEXT, syncNotices } from "./account-view.js";

const TOAST_STYLE = [
  "position:fixed",
  "left:50%",
  "bottom:calc(12px + env(safe-area-inset-bottom))",
  "transform:translateX(-50%)",
  "z-index:200",
  "display:flex",
  "align-items:center",
  "gap:8px",
  "width:min(440px,calc(100vw - 24px))",
  "margin:0",
  "padding:10px 12px",
  "box-sizing:border-box",
  "border:1px solid var(--sx-line,#6b4a3a)",
  "border-radius:10px",
  "background:var(--sx-card,#1a0b0e)",
  "color:var(--sx-text,#f6efe8)",
  "font-size:13px"
].join(";");

export function mountSyncUpdates({
  doc = globalThis.document,
  engine,
  isSheetOpen,
  checkRemote,
  applyRemote,
  subscribeToState,
  nameOf = (key) => key,
  onNoticesChanged = () => {},
  onError = () => {}
}) {
  let notices = [];
  let node = null;

  function ensureNode() {
    if (node) return node;
    node = doc.createElement("p");
    node.setAttribute("role", "status");
    node.setAttribute("aria-live", "polite");
    node.setAttribute("data-sync-update", "");
    node.style.cssText = TOAST_STYLE;
    node.style.display = "none";
    node.hidden = true;
    const text = doc.createElement("span");
    text.textContent = UPDATE_AVAILABLE_TEXT;
    const button = doc.createElement("button");
    button.type = "button";
    button.className = "btn btn--utility";
    button.setAttribute("data-sync-update-apply", "");
    button.textContent = "Обновить";
    button.addEventListener("click", () => {
      update().catch(onError);
    });
    node.appendChild(text);
    node.appendChild(button);
    return node;
  }

  function paint(available) {
    const target = ensureNode();
    if (!target.parentNode) doc.body.appendChild(target);
    target.hidden = !available;
    target.style.display = available ? "flex" : "none";
  }

  async function refresh() {
    notices = syncNotices(await engine.getState(), nameOf);
    onNoticesChanged();
    const available = Boolean(isSheetOpen()) && (await checkRemote());
    paint(available);
  }

  async function update() {
    await applyRemote();
    await refresh();
  }

  async function applyOnOpen() {
    await applyRemote();
    await refresh();
  }

  const unsubscribe = subscribeToState((_state, metadata) => {
    if (metadata?.kind === "session-open") applyOnOpen().catch(onError);
    else if (metadata?.kind === "remote-apply") refresh().catch(onError);
  });

  return {
    refresh,
    update,
    applyOnOpen,
    notices: () => notices,
    unmount() {
      unsubscribe?.();
      node?.remove();
    }
  };
}
