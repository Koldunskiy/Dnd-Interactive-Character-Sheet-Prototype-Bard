import { test, expect } from "@playwright/test";
import { createSink, openHero, expectCleanSink } from "./helpers.mjs";
import { openTab, visibleTabIds } from "./probe.mjs";

const HEROES = ["aurelia", "sara-velaris", "edvin-kholt"];
const VIEWPORTS = [{ width: 1440, height: 900 }, { width: 390, height: 844 }];
const MUST_HAVE_STUCK = {
  "sara-velaris": ["techniques", "technique-book", "lore"],
  aurelia: ["lore"],
  "edvin-kholt": ["lore"],
};
const SCROLL_Y = 700;
const SETTLE_MS = 1000;
const SAMPLE_MS = 900;
const SPACER_PX = 2400;
const MIN_RANGE = 500;
const TOLERANCE_PX = 2;

function sampleJumpDown(page) {
  return page.evaluate(async ({ y, ms }) => {
    const topbar = document.querySelector(".topbar");
    const label = (el) => el.tagName.toLowerCase() + (el.id ? `#${el.id}` : "") +
      (el.classList.length ? `.${[...el.classList].slice(0, 2).join(".")}` : "");
    const items = [...document.querySelectorAll("body *")]
      .filter((el) => {
        if (topbar.contains(el) || el.hasAttribute("data-e2e-spacer")) return false;
        if (getComputedStyle(el).position !== "sticky") return false;
        return el.offsetParent !== null && el.getBoundingClientRect().height > 0;
      })
      .map((el) => ({ el, name: label(el), gaps: [] }));
    window.scrollTo({ top: y, left: 0, behavior: "instant" });
    const t0 = performance.now();
    await new Promise((resolve) => {
      const tick = (now) => {
        const barBottom = topbar.getBoundingClientRect().bottom;
        for (const item of items) item.gaps.push(item.el.getBoundingClientRect().top - barBottom);
        if (now - t0 < ms) requestAnimationFrame(tick); else resolve();
      };
      requestAnimationFrame(tick);
    });
    await new Promise((resolve) => setTimeout(resolve, 600));
    return {
      compact: topbar.hasAttribute("data-compact"),
      barHeight: topbar.offsetHeight,
      headVar: document.documentElement.style.getPropertyValue("--sx-head-h"),
      compactVar: document.documentElement.style.getPropertyValue("--sx-head-compact"),
      items: items.map((item) => ({
        name: item.name,
        lastGap: Math.round(item.gaps[item.gaps.length - 1]),
        maxGap: Math.round(Math.max(...item.gaps)),
      })),
    };
  }, { y: SCROLL_Y, ms: SAMPLE_MS });
}

for (const hero of HEROES) {
  for (const viewport of VIEWPORTS) {
    test(`sticky blocks stay under the compacted header (${hero} ${viewport.width}x${viewport.height})`, async ({ page }) => {
      test.setTimeout(300000);
      await page.setViewportSize(viewport);
      const sink = createSink();
      await openHero(page, hero, sink);
      for (const tabId of await visibleTabIds(page)) {
        const where = `${hero} ${viewport.width} ${tabId}`;
        await openTab(page, tabId);
        await page.evaluate(({ tab, px }) => {
          document.querySelectorAll("[data-e2e-spacer]").forEach((node) => node.remove());
          const panel = document.querySelector(`[data-panel="${tab}"]`);
          const addSpacer = (host) => {
            const spacer = document.createElement("div");
            spacer.setAttribute("data-e2e-spacer", "");
            spacer.style.height = `${px}px`;
            spacer.style.pointerEvents = "none";
            host.append(spacer);
          };
          for (const el of panel.querySelectorAll("*")) {
            if (getComputedStyle(el).position !== "sticky" || el.offsetParent === null) continue;
            if (el.parentElement) addSpacer(el.parentElement);
          }
          addSpacer(panel);
          window.scrollTo({ top: 0, left: 0, behavior: "instant" });
        }, { tab: tabId, px: SPACER_PX });
        await page.waitForTimeout(SETTLE_MS);
        const range = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
        expect(range, `${where}: scroll range after the spacer`).toBeGreaterThanOrEqual(MIN_RANGE);
        const result = await sampleJumpDown(page);
        expect.soft(result.compact, `${where}: header compacted`).toBe(true);
        const stuck = result.items.filter((item) => Math.abs(item.lastGap) <= TOLERANCE_PX);
        if ((MUST_HAVE_STUCK[hero] ?? []).includes(tabId)) {
          expect.soft(stuck.length, `${where}: a sticky block is stuck under the header`).toBeGreaterThanOrEqual(1);
        }
        for (const item of stuck) {
          expect.soft(item.maxGap, `${where}: ${item.name} must never hang below the header (max gap ${item.maxGap}px)`)
            .toBeLessThanOrEqual(TOLERANCE_PX);
        }
        expect.soft(Math.abs(Number.parseFloat(result.compactVar) - result.barHeight),
          `${where}: --sx-head-compact (${result.compactVar}) equals the compact header height (${result.barHeight}px)`)
          .toBeLessThanOrEqual(1);
        expect.soft(result.headVar, `${where}: --sx-head-h settles to the compact height`).toBe(`${result.barHeight}px`);
      }
      expectCleanSink(sink);
    });
  }
}
