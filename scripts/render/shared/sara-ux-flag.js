import { usesSheetShell } from "../../characters.js";

let saraUxV12 = false;

export function isSaraUxV12() {
  return saraUxV12;
}

export function setSaraUxV12(enabled = false) {
  saraUxV12 = Boolean(enabled);
  return saraUxV12;
}

export function isSaraSheet(page) {
  return Boolean(
    page &&
    page.dataset?.screen === "sheet" &&
    usesSheetShell(page.dataset?.characterId, "sara"),
  );
}

export function applySaraUxV12({ page, body, root } = {}) {
  const enabled = isSaraSheet(page);
  setSaraUxV12(enabled);
  body?.classList?.toggle?.("sx-v12", enabled);
  if (root?.style) root.style.overflowAnchor = enabled ? "none" : "";
  if (page?.style) page.style.overflowAnchor = enabled ? "none" : "";
  return enabled;
}
