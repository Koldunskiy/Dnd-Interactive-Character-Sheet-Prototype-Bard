import { test, expect } from "@playwright/test";
import { createSink, openHero, expectCleanSink } from "./helpers.mjs";
import { openTab, visibleTabIds } from "./probe.mjs";

test.describe.configure({ mode: "parallel" });

const HEROES = {
  aurelia: ["profile", "sheet", "melee", "spells", "inventory", "lore", "spell-library"],
  "sara-velaris": ["profile", "sheet", "melee", "techniques", "inventory", "lore", "technique-book"],
  "edvin-kholt": ["profile", "sheet", "melee", "spells", "inventory", "lore", "spell-library", "infusions"],
};
const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 412, height: 915 },
  { width: 600, height: 960 },
  { width: 768, height: 1024 },
];
const BAR_PX = 56;
const SETTLE_MS = 600;
const MIN_SIM_RANGE = 100;
const MAX_SIM_Y = 600;
const STEP_PX = 20;
const STEP_WAIT_MS = 60;

function staticChecks(page) {
  return page.evaluate(() => {
    const bar = document.querySelector("header.topbar");
    const nav = document.querySelector("nav.tabs");
    const clipped = [];
    if (nav) {
      for (const label of nav.querySelectorAll(".tab-btn__label")) {
        const button = label.closest(".tab-btn");
        if (!button || button.getClientRects().length === 0 || label.getClientRects().length === 0) continue;
        const range = document.createRange();
        range.selectNodeContents(label);
        const text = range.getBoundingClientRect();
        const box = button.getBoundingClientRect();
        if (text.right > box.right + 0.5 || text.left < box.left - 0.5 || label.scrollWidth > label.clientWidth + 1) clipped.push(label.textContent.trim());
      }
    }
    return {
      pageOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      barTop: Math.round(bar.getBoundingClientRect().top),
      barOverflow: bar.scrollWidth > bar.clientWidth + 1,
      clipped,
    };
  });
}

async function simulateAddressBar(page, viewport) {
  const small = { width: viewport.width, height: viewport.height - BAR_PX };
  await page.setViewportSize(small);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(SETTLE_MS);
  const range = await page.evaluate(() => Math.round(document.documentElement.scrollHeight - window.innerHeight));
  if (range < MIN_SIM_RANGE) {
    await page.setViewportSize(viewport);
    return { range, flips: 0, skipped: true };
  }
  await page.evaluate(() => { window.__flips = 0; });
  const top = Math.min(range, MAX_SIM_Y);
  let hidden = false;
  for (let y = 0; y <= top; y += STEP_PX) {
    await page.evaluate((target) => window.scrollTo(0, target), y);
    await page.waitForTimeout(STEP_WAIT_MS);
    if (y >= 40 && !hidden) {
      await page.setViewportSize(viewport);
      hidden = true;
      await page.waitForTimeout(150);
    }
  }
  for (let y = top; y >= 0; y -= STEP_PX) {
    await page.evaluate((target) => window.scrollTo(0, target), y);
    await page.waitForTimeout(STEP_WAIT_MS);
    if (y <= 20 && hidden) {
      await page.setViewportSize(small);
      hidden = false;
      await page.waitForTimeout(150);
    }
  }
  await page.waitForTimeout(SETTLE_MS + 400);
  const flips = await page.evaluate(() => window.__flips);
  await page.setViewportSize(viewport);
  return { range, flips, skipped: false };
}

for (const [hero, tabs] of Object.entries(HEROES)) {
  test(`phone header exposes the expected tabs (${hero})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const sink = createSink();
    await openHero(page, hero, sink);
    expect(await visibleTabIds(page), "visible tab ids").toEqual(tabs);
    expectCleanSink(sink);
  });

  for (const viewport of VIEWPORTS) {
    for (const tabId of tabs) {
      test(`phone layout and a collapsing address bar do not break the header (${hero} ${viewport.width}x${viewport.height} ${tabId})`, async ({ page }) => {
        test.setTimeout(120000);
        await page.setViewportSize(viewport);
        const sink = createSink();
        await openHero(page, hero, sink);
        await page.evaluate(() => {
          window.__flips = 0;
          new MutationObserver(() => { window.__flips += 1; }).observe(document.querySelector("header.topbar"), { attributes: true, attributeFilter: ["data-compact"] });
        });
        await openTab(page, tabId);
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.waitForTimeout(SETTLE_MS);
        const failures = [];
        const checks = await staticChecks(page);
        if (checks.pageOverflow) failures.push(`${tabId}: the page scrolls horizontally`);
        if (checks.barTop !== 0) failures.push(`${tabId}: header top is ${checks.barTop}`);
        if (checks.barOverflow) failures.push(`${tabId}: header content overflows horizontally`);
        if (checks.clipped.length) failures.push(`${tabId}: clipped tab labels ${checks.clipped.join(", ")}`);
        const sim = await simulateAddressBar(page, viewport);
        if (!sim.skipped && sim.flips > 2) failures.push(`${tabId} (range ${sim.range}): header flipped ${sim.flips} times while the address bar collapsed`);
        console.table([{ hero, viewport: `${viewport.width}x${viewport.height}`, tab: tabId, range: sim.range, flips: sim.skipped ? "n/a" : sim.flips, pageOverflow: checks.pageOverflow, clipped: checks.clipped.join(" | ") || "-" }]);
        expect(failures, "phone header behaviour").toEqual([]);
        expectCleanSink(sink);
      });
    }
  }
}
