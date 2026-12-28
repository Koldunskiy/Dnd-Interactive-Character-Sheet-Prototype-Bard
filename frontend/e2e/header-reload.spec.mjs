import { test, expect } from "@playwright/test";
import { createSink, openHero, expectCleanSink } from "./helpers.mjs";
import { openTab, visibleTabIds } from "./probe.mjs";

const HEROES = ["aurelia", "sara-velaris", "edvin-kholt"];
const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 412, height: 915 },
  { width: 1000, height: 800 },
  { width: 1440, height: 900 },
];
const MIN_SCROLL_RANGE = 400;
const SETTLE_MS = 1500;
const LATE_JUMP_Y = 300;

function threshold(range) {
  return range < 48 ? Number.POSITIVE_INFINITY : Math.max(24, Math.min(140, Math.floor(range / 2)));
}

async function findLongTab(page) {
  for (const tabId of await visibleTabIds(page)) {
    await openTab(page, tabId);
    const range = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
    if (range >= MIN_SCROLL_RANGE) return tabId;
  }
  return null;
}

async function returnToHero(page, hero) {
  await page.waitForFunction(() => {
    const visible = (node) => Boolean(node) && node.getClientRects().length > 0;
    return visible(document.querySelector("header.topbar")) || visible(document.querySelector(".character-picker__button"));
  });
  const pick = page.locator(`.character-picker__button[data-hero="${hero}"]`);
  if (await pick.isVisible()) await pick.click();
  await expect(page.locator("header.topbar")).toBeVisible();
}

function measure(page) {
  return page.evaluate(() => {
    const bar = document.querySelector("header.topbar");
    const layout = document.querySelector(".app-layout");
    const margin = Number.parseFloat(getComputedStyle(bar).marginBottom) || 0;
    return {
      y: Math.round(window.scrollY),
      range: Math.round(document.documentElement.scrollHeight - window.innerHeight),
      compact: bar.hasAttribute("data-compact"),
      header: Math.round(bar.offsetHeight),
      margin: Math.round(margin),
      docTop: Math.round(layout.getBoundingClientRect().top + window.scrollY),
    };
  });
}

async function scenario(page, hero, tabId, mode) {
  await page.evaluate(() => window.scrollTo(0, 300));
  await page.waitForTimeout(900);
  await page.reload();
  await returnToHero(page, hero);
  await page.evaluate(() => {
    window.__flips = 0;
    new MutationObserver(() => { window.__flips += 1; }).observe(document.querySelector("header.topbar"), { attributes: true, attributeFilter: ["data-compact"] });
  });
  await openTab(page, tabId);
  if (mode === "late-jump") await page.evaluate((y) => window.scrollTo(0, y), LATE_JUMP_Y);
  await page.waitForTimeout(SETTLE_MS);
  const before = await measure(page);
  const flips = await page.evaluate(() => window.__flips);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(900);
  const after = await measure(page);
  return { mode, before, flips, after };
}

for (const hero of HEROES) {
  for (const viewport of VIEWPORTS) {
    test(`a reload on a scrolled page keeps the content in place (${hero} ${viewport.width}x${viewport.height})`, async ({ page }) => {
      test.setTimeout(240000);
      await page.setViewportSize(viewport);
      const sink = createSink();
      await openHero(page, hero, sink);
      const tabId = await findLongTab(page);
      expect(tabId, "a tab with a scroll range of at least 400px").not.toBeNull();
      await openTab(page, tabId);
      const rows = [];
      const failures = [];
      for (const mode of ["native", "late-jump"]) {
        const result = await scenario(page, hero, tabId, mode);
        const { before, after, flips } = result;
        rows.push({ hero, viewport: `${viewport.width}x${viewport.height}`, mode, y: before.y, range: before.range, compact: before.compact, flips, docTopBefore: before.docTop, docTopAfter: after.docTop, header: after.header, margin: after.margin });
        if (mode === "late-jump" && before.y < 100) failures.push(`${mode}: the scroll jump did not hold (y=${before.y})`);
        if (before.y >= threshold(before.range) && !before.compact) failures.push(`${mode}: header is expanded at y=${before.y}`);
        if (before.y <= 15 && before.compact) failures.push(`${mode}: header is compact at y=${before.y}`);
        if (flips > 2) failures.push(`${mode}: header flipped ${flips} times`);
        if (Math.abs(before.docTop - after.docTop) > 1) failures.push(`${mode}: content moved ${before.docTop} -> ${after.docTop} when the header expanded`);
        if (after.docTop < after.header + after.margin - 1) failures.push(`${mode}: content starts at ${after.docTop}, under the header (${after.header} + ${after.margin})`);
        if (after.compact) failures.push(`${mode}: header stays compact at the top`);
      }
      console.table(rows);
      expect(failures, "reload on a scrolled page").toEqual([]);
      expectCleanSink(sink);
    });
  }
}
