import {
  DECIDE_LABEL,
  UPDATE_AVAILABLE_TEXT,
  decisionToastText,
  syncNotices
} from "./account-view.js";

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
  onOpenDecisions = () => {},
  onSettled = () => {},
  onError = () => {}
}) {
  let notices = [];
  let decisions = [];
  let updateNode = null;
  let decisionNode = null;

  function createToast(marker, buttonMarker, buttonLabel, onClick) {
    const node = doc.createElement("p");
    node.setAttribute("role", "status");
    node.setAttribute("aria-live", "polite");
    node.setAttribute(marker, "");
    node.style.cssText = TOAST_STYLE;
    node.style.display = "none";
    node.hidden = true;
    const text = doc.createElement("span");
    const button = doc.createElement("button");
    button.type = "button";
    button.className = "btn btn--utility";
    button.setAttribute(buttonMarker, "");
    button.textContent = buttonLabel;
    button.addEventListener("click", () => {
      Promise.resolve(onClick()).catch(onError);
    });
    node.appendChild(text);
    node.appendChild(button);
    return node;
  }

  function show(node, visible, text) {
    if (!node.parentNode) doc.body.appendChild(node);
    if (text !== undefined) node.children[0].textContent = text;
    node.hidden = !visible;
    node.style.display = visible ? "flex" : "none";
  }

  function paint(updateVisible, decisionVisible) {
    updateNode ??= createToast("data-sync-update", "data-sync-update-apply", "Обновить", update);
    decisionNode ??= createToast("data-sync-decision", "data-sync-decision-open", DECIDE_LABEL, () =>
      onOpenDecisions()
    );
    const first = decisions[0];
    show(
      decisionNode,
      decisionVisible,
      decisionVisible
        ? decisionToastText(decisions.length, nameOf(first.clientKey ?? first.characterId))
        : undefined
    );
    show(updateNode, updateVisible, UPDATE_AVAILABLE_TEXT);
  }

  async function settle() {
    const list = await engine.getDecisions();
    const automatic = list.filter((item) => item.autoChoice);
    if (automatic.length === 0) return list;
    for (const item of automatic) {
      try {
        await engine.resolve(item.characterId, item.autoChoice);
      } catch (error) {
        onError(error);
      }
    }
    await applyRemote();
    onSettled();
    return engine.getDecisions();
  }

  async function refresh() {
    decisions = await settle();
    notices = syncNotices(decisions, nameOf);
    onNoticesChanged();
    const open = Boolean(isSheetOpen());
    const decisionVisible = open && decisions.length > 0;
    const updateVisible = open && !decisionVisible && (await checkRemote());
    paint(updateVisible, decisionVisible);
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
    decisionCount: () => decisions.length,
    unmount() {
      unsubscribe?.();
      updateNode?.remove();
      decisionNode?.remove();
    }
  };
}
