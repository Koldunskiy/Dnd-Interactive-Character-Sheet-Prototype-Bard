import { test, expect } from "@playwright/test";
import { HEROES, createSink, openHero } from "./helpers.mjs";

for (const hero of HEROES) {
  test(`startup uses woff2 fonts, webp posters and sized icons (${hero})`, async ({ page }) => {
    const sink = createSink();
    await openHero(page, hero, sink);
    await page.waitForLoadState("networkidle");
    expect(sink.fonts.length, "font requests").toBeGreaterThan(0);
    expect(sink.fonts.filter((name) => !name.endsWith(".woff2")), "non-woff2 font requests").toEqual([]);
    const icon = await page.locator('link[rel="icon"]').getAttribute("href");
    expect(icon).toBe("./bardfav-32.png");
    const touch = await page.locator('link[rel="apple-touch-icon"]').getAttribute("href");
    expect(touch).toBe("./bardfav-192.png");
    const posters = await page.evaluate(() => [...document.querySelectorAll("video[poster]")].map((video) => video.getAttribute("poster")));
    for (const poster of posters) expect(poster).toMatch(/\.webp$/);
    expect(sink.badResponses, "responses with status >= 400").toEqual([]);
    expect(sink.external, "external requests").toEqual([]);
    test.info().annotations.push({ type: "fonts", description: sink.fonts.join(", ") });
  });
}
