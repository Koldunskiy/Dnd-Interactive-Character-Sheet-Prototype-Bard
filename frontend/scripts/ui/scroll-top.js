export const SCROLL_TOP_THRESHOLD = 400;

export function isScrollTopVisible(scrollY, threshold = SCROLL_TOP_THRESHOLD) {
  const value = Number(scrollY);
  return Number.isFinite(value) && value >= threshold;
}

export function computeFooterLift(bottomOffset, footerHeight) {
  const offset = Number.parseFloat(bottomOffset);
  const height = Number(footerHeight);
  if (!Number.isFinite(height) || height <= 0) return 0;
  return Math.max(0, Math.ceil((Number.isFinite(offset) ? offset : 0) + height));
}

export function bindScrollTop(doc = globalThis.document, win = globalThis.window) {
  const button = doc?.querySelector?.("[data-scroll-top]");
  if (!button || !win) return false;
  if (button.dataset.scrollTopBound === "true") return true;
  button.dataset.scrollTopBound = "true";

  let frame = 0;
  const sync = () => {
    frame = 0;
    button.dataset.visible = String(isScrollTopVisible(win.scrollY));
    const footer = doc.querySelector(".combat-primary-footer");
    const shown = Boolean(footer) && footer.getClientRects().length > 0;
    const lift = shown ? computeFooterLift(win.getComputedStyle(footer).bottom, footer.offsetHeight) : 0;
    button.style.setProperty("--scroll-top-lift", `${lift}px`);
  };
  const schedule = () => {
    if (!frame) frame = win.requestAnimationFrame(sync);
  };

  win.addEventListener("scroll", schedule, { passive: true });
  win.addEventListener("resize", schedule);
  doc.addEventListener("click", schedule, true);
  button.addEventListener("click", () => {
    const reduce = Boolean(win.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
    win.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  });
  sync();
  return true;
}
