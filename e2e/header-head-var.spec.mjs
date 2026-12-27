import { test, expect } from "@playwright/test";
import { createSink, openHero, expectCleanSink } from "./helpers.mjs";
import { openTab } from "./probe.mjs";

test("the head height variable is written once after the header animation, not on every frame", async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    window.__headWrites = [];
    const original = CSSStyleDeclaration.prototype.setProperty;
    CSSStyleDeclaration.prototype.setProperty = function setProperty(name, value, ...rest) {
      if (name === "--sx-head-h") window.__headWrites.push({ at: performance.now(), value: String(value) });
      return original.call(this, name, value, ...rest);
    };
  });
  const sink = createSink();
  await openHero(page, "aurelia", sink);
  await openTab(page, "spells");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(1000);
  for (const [label, target, expectCompact] of [["compact", 400, true], ["expand", 0, false]]) {
    const start = await page.evaluate((y) => {
      window.__headWrites.length = 0;
      const now = performance.now();
      window.scrollTo(0, y);
      return now;
    }, target);
    await page.waitForTimeout(1200);
    const result = await page.evaluate((from) => {
      const bar = document.querySelector(".topbar");
      return {
        writes: window.__headWrites.map((entry) => ({ dt: Math.round(entry.at - from), value: entry.value })),
        compact: bar.hasAttribute("data-compact"),
        height: bar.offsetHeight,
        css: document.documentElement.style.getPropertyValue("--sx-head-h"),
      };
    }, start);
    const info = `${label}: ${JSON.stringify(result.writes)}`;
    expect(result.compact, `${label}: header state`).toBe(expectCompact);
    expect(result.writes.filter((entry) => entry.dt < 300), `no writes during the animation (${info})`).toEqual([]);
    expect(result.writes.length, `at least one write after the animation (${info})`).toBeGreaterThanOrEqual(1);
    expect(result.writes.length, `at most three writes after the animation (${info})`).toBeLessThanOrEqual(3);
    expect(result.css, `${label}: final value equals the rendered height`).toBe(`${result.height}px`);
  }
  expectCleanSink(sink);
});
