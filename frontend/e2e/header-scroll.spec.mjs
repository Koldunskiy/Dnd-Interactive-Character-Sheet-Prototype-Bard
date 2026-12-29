import { test, expect } from "@playwright/test";
import { createSink, openHero, expectCleanSink } from "./helpers.mjs";
import { openTab, visibleTabIds } from "./probe.mjs";

const HEROES = ["aurelia", "sara-velaris", "edvin-kholt"];
const VIEWPORTS = [{ width: 1440, height: 900 }, { width: 1000, height: 800 }];
const SETTLE_MS = 450;
const MIN_SCROLL_RANGE = 400;
const COMPACT_ON = 140;
const COMPACT_OFF = 15;

function sample(page) {
  return page.evaluate(() => {
    const topbar = document.querySelector(".topbar");
    const layout = document.querySelector(".app-layout");
    return {
      y: Math.round(window.scrollY),
      compact: topbar.hasAttribute("data-compact"),
      headerHeight: Math.round(topbar.offsetHeight),
      headerTop: Math.round(topbar.getBoundingClientRect().top),
      layoutDocTop: Math.round(layout.getBoundingClientRect().top + window.scrollY),
    };
  });
}

async function findLongTab(page) {
  for (const tabId of await visibleTabIds(page)) {
    await openTab(page, tabId);
    const range = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
    if (range >= MIN_SCROLL_RANGE) return tabId;
  }
  return null;
}

for (const hero of HEROES) {
  for (const viewport of VIEWPORTS) {
    test(`the masthead compacts and expands without moving the page content (${hero} ${viewport.width}x${viewport.height})`, async ({ page }) => {
      test.setTimeout(180000);
      await page.setViewportSize(viewport);
      const sink = createSink();
      await openHero(page, hero, sink);
      const tabId = await findLongTab(page);
      expect(tabId, "a tab with a scroll range of at least 400px").not.toBeNull();
      await openTab(page, tabId);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(SETTLE_MS);
      const path = [];
      for (let y = 0; y <= 400; y += 20) path.push(y);
      for (let y = 380; y >= 0; y -= 20) path.push(y);
      const samples = [];
      for (const y of path) {
        await page.evaluate((target) => window.scrollTo(0, target), y);
        await page.waitForTimeout(SETTLE_MS);
        samples.push(await sample(page));
      }
      const tops = samples.map((item) => item.layoutDocTop);
      expect(Math.max(...tops) - Math.min(...tops), `layout document top moved: ${JSON.stringify([...new Set(tops)])}`).toBeLessThanOrEqual(1);
      expect(samples.every((item) => item.headerTop === 0), "the masthead stays at the top of the viewport").toBe(true);
      for (const item of samples) {
        if (item.y >= COMPACT_ON) expect(item.compact, `compact at y=${item.y}`).toBe(true);
        if (item.y <= COMPACT_OFF) expect(item.compact, `expanded at y=${item.y}`).toBe(false);
      }
      const expanded = Math.max(...samples.filter((item) => !item.compact).map((item) => item.headerHeight));
      const compact = Math.min(...samples.filter((item) => item.compact).map((item) => item.headerHeight));
      expect(compact, "compact masthead is visibly shorter").toBeLessThan(expanded - 40);
      expectCleanSink(sink);
    });
  }
}
