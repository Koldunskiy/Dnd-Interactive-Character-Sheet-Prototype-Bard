import { test, expect } from "@playwright/test";
import { HEROES, VIEWPORTS, createSink, openHero, expectCleanSink } from "./helpers.mjs";

for (const hero of HEROES) {
  for (const viewport of [VIEWPORTS[0], VIEWPORTS[2]]) {
    test(`optimized assets load locally (${hero}, ${viewport.name})`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      const sink = createSink();
      await openHero(page, hero, sink);

      const fonts = await page.evaluate(() =>
        performance.getEntriesByType("resource")
          .map((entry) => entry.name)
          .filter((name) => /\.(woff2?|ttf)(?:\?|$)/.test(name))
      );
      expect(fonts.length, "font resources").toBeGreaterThan(0);
      expect(fonts.some((name) => name.endsWith(".ttf")), "no TTF resources").toBe(false);
      expect(fonts.every((name) => name.endsWith(".woff2")), "all font resources use WOFF2").toBe(true);

      await page.waitForLoadState("networkidle");
      if (hero === "aurelia") {
        const poster = await page.locator("video").first().getAttribute("poster");
        expect(poster, "Aurelia poster").toBe("./assets/portrait.webp");
        const loaded = await page.evaluate(() =>
          performance.getEntriesByType("resource")
            .some((entry) => entry.name.includes("/assets/portrait.webp"))
        );
        expect(loaded, "WebP poster resource").toBe(true);
      }

      const iconLinks = await page.locator('head link[rel~="icon"], head link[rel="apple-touch-icon"]').evaluateAll((links) =>
        links.map((link) => link.getAttribute("href"))
      );
      expect(iconLinks, "web icon links").toContain("./assets/favicon-32x32.png");
      expect(iconLinks, "apple touch icon link").toContain("./assets/apple-touch-icon.png");

      expectCleanSink(sink);
    });
  }
}
