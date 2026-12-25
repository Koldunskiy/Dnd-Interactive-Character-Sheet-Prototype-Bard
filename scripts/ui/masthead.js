export const MAST_WIDE_QUERY = "(min-width: 700px) and (min-height: 501px)";

const TITLE_CLASS = "mast-title";

export function activeChapter(doc) {
  const button = doc.querySelector(".tab-btn.is-active[data-tab]");
  const id = button?.dataset?.tab ?? "";
  const label = button?.querySelector?.(".tab-btn__label")?.textContent?.trim() ?? "";
  const panel = id ? doc.querySelector(`.tab-panel[data-panel="${id}"]`) : null;
  const heading = panel?.querySelector?.(".chapter > h2")?.textContent?.trim() ?? "";
  const title = id === "melee" ? (label || heading) : (heading || label);
  return { id, title };
}

export function placeTabs(topbar, nav, content, wide) {
  if (!topbar || !nav || !content) return false;
  if (wide) {
    if (nav.parentElement === topbar) return false;
    topbar.insertBefore(nav, topbar.querySelector(`.${TITLE_CLASS}`));
    return true;
  }
  if (nav.parentElement === content) return false;
  content.insertBefore(nav, content.querySelector(".tab-panels"));
  return true;
}

export function syncMasthead(topbar, doc) {
  const { id, title } = activeChapter(doc);
  if (id) topbar.dataset.chapter = id;
  else delete topbar.dataset.chapter;
  const heading = topbar.querySelector(`.${TITLE_CLASS}`);
  if (heading && heading.textContent !== title) heading.textContent = title;
}

export function bindMasthead(topbar, doc = globalThis.document, win = globalThis.window) {
  if (!topbar?.dataset || typeof topbar.querySelector !== "function" || typeof topbar.append !== "function") return false;
  if (typeof doc?.querySelector !== "function" || typeof doc?.createElement !== "function") return false;
  if (topbar.dataset.mastBound === "true") return false;
  topbar.dataset.mastBound = "true";
  if (!topbar.querySelector(`.${TITLE_CLASS}`)) {
    const heading = doc.createElement("h2");
    heading.className = TITLE_CLASS;
    topbar.append(heading);
  }
  const nav = doc.querySelector("nav.tabs");
  const content = doc.querySelector(".content");
  const query = win?.matchMedia?.(MAST_WIDE_QUERY);
  const place = () => placeTabs(topbar, nav, content, query?.matches === true);
  place();
  query?.addEventListener?.("change", place);
  syncMasthead(topbar, doc);
  const Observer = win?.MutationObserver ?? globalThis.MutationObserver;
  if (nav && typeof Observer === "function") {
    new Observer(() => syncMasthead(topbar, doc)).observe(nav, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["class"],
    });
  }
  return true;
}

export const COMPACT_MIN_SCROLL_RANGE = 260;

export function canCompactHeader(scrollRange) {
  const range = Number(scrollRange);
  return Number.isFinite(range) && range >= COMPACT_MIN_SCROLL_RANGE;
}
