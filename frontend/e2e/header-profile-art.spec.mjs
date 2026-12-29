import { test, expect } from "@playwright/test";
import { createSink, openHero, expectCleanSink } from "./helpers.mjs";
import { openTab } from "./probe.mjs";

test("the Hero tab shows its own chapter art", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const sink = createSink();
  await openHero(page, "aurelia", sink);
  await openTab(page, "profile");
  await page.waitForTimeout(500);
  const info = await page.evaluate(async () => {
    const bar = document.querySelector(".topbar");
    const response = await fetch("/assets/chapters/profile.webp");
    const buffer = await response.arrayBuffer();
    return {
      chapter: bar.dataset.chapter,
      art: getComputedStyle(bar).getPropertyValue("--mast-art"),
      status: response.status,
      type: response.headers.get("content-type"),
      size: buffer.byteLength,
    };
  });
  expect(info.chapter).toBe("profile");
  expect(info.art).toContain("profile.webp");
  expect(info.status).toBe(200);
  expect(info.type).toContain("image/webp");
  expect(info.size).toBeGreaterThanOrEqual(20000);
  expect(info.size).toBeLessThanOrEqual(130000);
  expectCleanSink(sink);
});
