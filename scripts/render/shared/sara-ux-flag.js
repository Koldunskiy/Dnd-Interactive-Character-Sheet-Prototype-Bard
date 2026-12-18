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
    usesSheetShell(page.dataset?.characterId, "sheet"),
  );
}

export function applySaraUxBodyClasses({ page, body } = {}) {
  const enabled = isSaraSheet(page);
  body?.classList?.toggle?.("sara-ux", enabled);
  body?.classList?.toggle?.("sx-v11", enabled);
  return enabled;
}

export function applySaraUxV12({ page, body, root, enabled: explicitEnabled = null } = {}) {
  const enabled = explicitEnabled === null ? isSaraSheet(page) : Boolean(explicitEnabled);
  setSaraUxV12(enabled);
  body?.classList?.toggle?.("sx-v12", enabled);
  if (root?.style) root.style.overflowAnchor = enabled ? "none" : "";
  if (page?.style) page.style.overflowAnchor = enabled ? "none" : "";
  return enabled;
}
