import { test, expect } from "@playwright/test";
import { createSink, openHero, expectCleanSink } from "./helpers.mjs";
import { openTab, visibleTabIds } from "./probe.mjs";

const HEROES = ["aurelia", "sara-velaris", "edvin-kholt"];
const MIN_RANGE = 48;
const SETTLE_MS = 700;

for (const hero of HEROES) {
  test(`every scrollable tab compacts the masthead and does not flip in a loop (${hero})`, async ({ page }) => {
    test.setTimeout(240000);
    await page.setViewportSize({ width: 1440, height: 900 });
    const sink = createSink();
    await openHero(page, hero, sink);
    await page.evaluate(() => {
      window.__flips = 0;
      new MutationObserver(() => { window.__flips += 1; }).observe(document.querySelector(".topbar"), { attributes: true, attributeFilter: ["data-compact"] });
    });
    const rows = [];
    const failures = [];
    for (const tabId of await visibleTabIds(page)) {
      await openTab(page, tabId);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(SETTLE_MS);
      const range = await page.evaluate(() => Math.round(document.documentElement.scrollHeight - window.innerHeight));
      if (range < MIN_RANGE) {
        rows.push({ hero, tab: tabId, range, compactAtBottom: "n/a (no scroll)", flips: 0 });
        continue;
      }
      await page.evaluate(() => { window.__flips = 0; });
      await page.evaluate((y) => window.scrollTo(0, y), range);
      await page.waitForTimeout(SETTLE_MS);
      const compactAtBottom = await page.evaluate(() => document.querySelector(".topbar").hasAttribute("data-compact"));
      await page.waitForTimeout(1200);
      const flips = await page.evaluate(() => window.__flips);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(SETTLE_MS);
      const compactAtTop = await page.evaluate(() => document.querySelector(".topbar").hasAttribute("data-compact"));
      rows.push({ hero, tab: tabId, range, compactAtBottom, flips, compactAtTop });
      if (!compactAtBottom) failures.push(`${tabId} (range ${range}): masthead is not compact at the bottom`);
      if (flips > 1) failures.push(`${tabId} (range ${range}): masthead flipped ${flips} times while idle at the bottom`);
      if (compactAtTop) failures.push(`${tabId} (range ${range}): masthead stays compact at the top`);
    }
    console.table(rows);
    expect(failures, "masthead behaviour on scrollable tabs").toEqual([]);
    expectCleanSink(sink);
  });
}
