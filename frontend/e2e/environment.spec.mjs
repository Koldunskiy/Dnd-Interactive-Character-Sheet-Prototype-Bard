import { test, expect } from "@playwright/test";
import { createSink, openHero } from "./helpers.mjs";

test.skip(process.env.E2E_CONTAINER !== "1", "runs only in the Linux container used by CI");

test("tab labels render with the pinned sans font", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openHero(page, "aurelia", createSink());
  const client = await page.context().newCDPSession(page);
  await client.send("DOM.enable");
  await client.send("CSS.enable");
  const { root } = await client.send("DOM.getDocument");
  const { nodeId } = await client.send("DOM.querySelector", {
    nodeId: root.nodeId,
    selector: ".tab-btn__label"
  });
  const { fonts } = await client.send("CSS.getPlatformFontsForNode", { nodeId });
  expect(fonts.length).toBeGreaterThan(0);
  expect(fonts.every((font) => font.familyName === "Liberation Sans")).toBe(true);
});
