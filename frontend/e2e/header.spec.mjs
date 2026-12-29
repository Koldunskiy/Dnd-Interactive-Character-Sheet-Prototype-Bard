import { test, expect } from "@playwright/test";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { HEROES, VIEWPORTS, createSink, openHero, expectCleanSink } from "./helpers.mjs";

const BASELINE_PATH = fileURLToPath(new URL("./header-baseline.json", import.meta.url));
const RECORD = process.env.E2E_RECORD_BASELINE === "1";
const recorded = {};

function readBaseline() {
  if (!existsSync(BASELINE_PATH)) return { values: {} };
  return JSON.parse(readFileSync(BASELINE_PATH, "utf8"));
}

async function sweep(page) {
  return page.evaluate(async () => {
    const bar = document.querySelector("header.topbar");
    const frame = () => new Promise((resolveFrame) => requestAnimationFrame(() => requestAnimationFrame(resolveFrame)));
    window.scrollTo(0, 0);
    await frame();
    const expandedHeight = Math.round(bar.getBoundingClientRect().height);
    const total = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    let state = bar.hasAttribute("data-compact");
    let toggles = 0;
    const heights = new Set([expandedHeight]);
    const visit = async (y) => {
      window.scrollTo(0, y);
      await frame();
      const now = bar.hasAttribute("data-compact");
      if (now !== state) {
        toggles += 1;
        state = now;
      }
      heights.add(Math.round(bar.getBoundingClientRect().height));
    };
    const steps = 30;
    for (let i = 1; i <= steps; i += 1) await visit((total * i) / steps);
    for (let i = steps - 1; i >= 0; i -= 1) await visit((total * i) / steps);
    return {
      total,
      toggles,
      expandedHeight,
      distinctHeights: heights.size,
      overflowX: document.documentElement.scrollWidth - window.innerWidth
    };
  });
}

test.afterAll(() => {
  if (!RECORD) return;
  const payload = {
    baseSha: process.env.E2E_BASE_SHA ?? "",
    note: "Max expanded header height (px) over all visible tabs, recorded on unchanged main",
    values: recorded
  };
  writeFileSync(BASELINE_PATH, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
});

for (const hero of HEROES) {
  for (const viewport of VIEWPORTS) {
    test(`header is stable while scrolling every tab (${hero}, ${viewport.name})`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      const sink = createSink();
      await openHero(page, hero, sink);
      const tabs = page.locator("[data-tab]:visible");
      const count = await tabs.count();
      expect(count, "visible tabs").toBeGreaterThan(0);
      let maxExpanded = 0;
      const report = [];
      for (let index = 0; index < count; index += 1) {
        const tab = tabs.nth(index);
        const id = await tab.getAttribute("data-tab");
        await tab.click();
        await expect(page.locator(`[data-panel="${id}"]`).first()).toBeVisible();
        const result = await sweep(page);
        report.push({ tab: id, ...result });
        maxExpanded = Math.max(maxExpanded, result.expandedHeight);
        expect(result.toggles, `compact toggles on tab ${id}`).toBeLessThanOrEqual(2);
        expect(result.overflowX, `horizontal overflow on tab ${id}`).toBeLessThanOrEqual(1);
      }
      await test.info().attach("header-sweep.json", { body: JSON.stringify(report, null, 2), contentType: "application/json" });
      if (RECORD) {
        recorded[`${hero}|${viewport.name}`] = maxExpanded;
      } else {
        const baseline = readBaseline().values[`${hero}|${viewport.name}`];
        expect(baseline, "baseline value exists").toBeGreaterThan(0);
        expect(maxExpanded, "expanded header height vs baseline").toBeLessThanOrEqual(Math.ceil(baseline * 1.05));
      }
      if (sink.warnings.length) {
        test.info().annotations.push({ type: "console-warnings", description: sink.warnings.join(" | ") });
      }
      expectCleanSink(sink);
    });

    test(`tabs inside the header stand in one row (${hero}, ${viewport.name})`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      const sink = createSink();
      const bar = await openHero(page, hero, sink);
      const nav = bar.locator("nav.tabs");
      if ((await nav.count()) === 0) {
        test.info().annotations.push({ type: "skipped-reason", description: "nav.tabs is not inside header.topbar for this layout" });
        return;
      }
      const centers = await nav.locator("[data-tab]:visible").evaluateAll((buttons) =>
        buttons.map((button) => {
          const box = button.getBoundingClientRect();
          return Math.round(box.top + box.height / 2);
        })
      );
      expect(centers.length, "visible tab buttons").toBeGreaterThan(0);
      expect(Math.max(...centers) - Math.min(...centers), "vertical spread of tab buttons").toBeLessThanOrEqual(4);
      expectCleanSink(sink);
    });
  }

  for (const viewport of [VIEWPORTS[0], VIEWPORTS[2]]) {
    test(`choose-characters returns to the picker (${hero}, ${viewport.name})`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      const sink = createSink();
      const bar = await openHero(page, hero, sink);
      await bar.locator("details.service-menu > summary").click();
      await page.locator('[data-app-action="choose-characters"]').click();
      await expect(page.locator('.page[data-screen="characters"]')).toBeVisible();
      await expect(page.locator(".character-picker__button").first()).toBeVisible();
      expectCleanSink(sink);
    });
  }
}
