import { test, expect } from "@playwright/test";
import { createSink, openHero, expectCleanSink } from "./helpers.mjs";
import { openTab, visibleTabIds } from "./probe.mjs";

const WIDTHS = [1000, 1100, 1180, 1280];
const HEIGHT = 900;
const MIN_SCROLL_RANGE = 400;
const SETTLE_MS = 900;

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
    const nav = document.querySelector(".topbar > nav.tabs") ?? document.querySelector("nav.tabs");
    const inHeader = Boolean(nav.closest(".topbar"));
    const rows = [];
    for (const label of nav.querySelectorAll(".tab-btn__label")) {
      const button = label.closest(".tab-btn");
      if (!button || button.getClientRects().length === 0 || label.getClientRects().length === 0) continue;
      const style = getComputedStyle(button);
      const range = document.createRange();
      range.selectNodeContents(label);
      const text = range.getBoundingClientRect();
      const box = button.getBoundingClientRect();
      const limit = box.right - Number.parseFloat(style.paddingRight) - Number.parseFloat(style.borderRightWidth);
      const clipped = text.right > limit + 1 || label.scrollWidth > label.clientWidth + 1;
      rows.push({ text: label.textContent.trim(), textRight: Math.round(text.right), limit: Math.round(limit), clipped });
    }
    return {
      inHeader,
      rows,
      navOverflow: nav.scrollWidth > nav.clientWidth + 1,
      pageOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    };
  });
}

test("Edvin tab labels fit at laptop widths", async ({ page }) => {
  test.setTimeout(300000);
  await page.setViewportSize({ width: WIDTHS[WIDTHS.length - 1], height: HEIGHT });
  const sink = createSink();
  await openHero(page, "edvin-kholt", sink);
  const tabId = await findLongTab(page);
  expect(tabId, "a tab with a scroll range of at least 400px").not.toBeNull();
  await openTab(page, tabId);
  const table = [];
  const failures = [];
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: HEIGHT });
    for (const state of ["expanded", "compact"]) {
      await page.evaluate((y) => window.scrollTo(0, y), state === "compact" ? 300 : 0);
      await page.waitForTimeout(SETTLE_MS + 400);
      const compact = await page.evaluate(() => document.querySelector(".topbar").hasAttribute("data-compact"));
      if ((state === "compact") !== compact) {
        failures.push(`${width} ${state}: unexpected header state (compact=${compact})`);
        continue;
      }
      const { inHeader, rows, navOverflow, pageOverflow } = await measureLabels(page);
      const clippedTexts = rows.filter((row) => row.clipped).map((row) => row.text);
      table.push({ width, state, tabsInHeader: inHeader, labels: rows.length, clipped: clippedTexts.join(" | ") || "-", navOverflow, pageOverflow });
      if (rows.length === 0) failures.push(`${width} ${state}: no visible tab labels found`);
      if (clippedTexts.length) failures.push(`${width} ${state}: clipped ${clippedTexts.join(", ")}`);
      if (navOverflow) failures.push(`${width} ${state}: tab row overflows horizontally`);
      if (pageOverflow) failures.push(`${width} ${state}: the page scrolls horizontally`);
    }
  }
  console.table(table);
  expect(failures, "Edvin tab labels at laptop widths").toEqual([]);
  expectCleanSink(sink);
});
