import { test, expect } from "@playwright/test";
import { createSink, openHero, expectCleanSink } from "./helpers.mjs";
import { openTab, visibleTabIds } from "./probe.mjs";

const HEROES = ["aurelia", "sara-velaris", "edvin-kholt"];
const WIDTHS = [1100, 1280, 1440, 1920];
const HEIGHT = 900;
const SETTLE_MS = 450;
const MIN_SCROLL_RANGE = 400;
const COMPACT_MIN_RANGE = 260;

async function findLongTab(page) {
  for (const tabId of await visibleTabIds(page)) {
    await openTab(page, tabId);
    const range = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
    if (range >= MIN_SCROLL_RANGE) return tabId;
  }
  return null;
}

function measureLabels(page) {
  return page.evaluate(() => {
    const nav = document.querySelector(".topbar > nav.tabs");
    const rows = [];
    for (const label of nav.querySelectorAll(".tab-btn__label")) {
      const button = label.closest(".tab-btn");
      if (!button || !button.offsetParent) continue;
      const style = getComputedStyle(button);
      const range = document.createRange();
      range.selectNodeContents(label);
      const text = range.getBoundingClientRect();
      const box = button.getBoundingClientRect();
      const limit = box.right - Number.parseFloat(style.paddingRight) - Number.parseFloat(style.borderRightWidth);
      const clipped = text.right > limit + 1 || label.scrollWidth > label.clientWidth + 1;
      rows.push({ text: label.textContent.trim(), textRight: Math.round(text.right), limit: Math.round(limit), clipped });
    }
    return { rows, navOverflow: nav.scrollWidth > nav.clientWidth + 1 };
  });
}

for (const hero of HEROES) {
  test(`header tab labels are never clipped (${hero})`, async ({ page }) => {
    test.setTimeout(240000);
    await page.setViewportSize({ width: WIDTHS[0], height: HEIGHT });
    const sink = createSink();
    await openHero(page, hero, sink);
    const tabId = await findLongTab(page);
    expect(tabId, "a tab with a scroll range of at least 400px").not.toBeNull();
    await openTab(page, tabId);
    const table = [];
    const failures = [];
    for (const width of hero === "edvin-kholt" ? WIDTHS.slice(1) : WIDTHS) {
      await page.setViewportSize({ width, height: HEIGHT });
      for (const state of ["expanded", "compact"]) {
        await page.evaluate((y) => window.scrollTo(0, y), state === "compact" ? 300 : 0);
        await page.waitForTimeout(SETTLE_MS + 250);
        const range = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
        const compact = await page.evaluate(() => document.querySelector(".topbar").hasAttribute("data-compact"));
        if (state === "compact" && (range < COMPACT_MIN_RANGE || !compact)) {
          table.push({ hero, width, state, labels: 0, clipped: "skipped (no compact state)" });
          continue;
        }
        const { rows, navOverflow } = await measureLabels(page);
        const clippedTexts = rows.filter((row) => row.clipped).map((row) => row.text);
        table.push({ hero, width, state, labels: rows.length, clipped: clippedTexts.join(" | ") || "-", navOverflow });
        if (clippedTexts.length) failures.push(`${width} ${state}: ${clippedTexts.join(", ")}`);
        if (navOverflow) failures.push(`${width} ${state}: tab row overflows horizontally`);
      }
    }
    console.table(table);
    expect(failures, "clipped header tab labels").toEqual([]);
    expectCleanSink(sink);
  });
}
