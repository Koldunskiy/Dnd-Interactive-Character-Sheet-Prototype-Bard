import { test, expect } from "@playwright/test";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createSink, openHero, expectCleanSink } from "./helpers.mjs";
import { commitProbe, openTab, visibleTabIds } from "./probe.mjs";

const BASELINE_PATH = fileURLToPath(new URL("./panels-baseline.json", import.meta.url));
const RECORD = process.env.E2E_RECORD_PANELS === "1";
const HEROES = ["aurelia", "sara-velaris", "edvin-kholt"];
const recorded = {};

function readBaseline() {
  if (!existsSync(BASELINE_PATH)) return { values: {} };
  return JSON.parse(readFileSync(BASELINE_PATH, "utf8"));
}

async function panelHash(page, tabId) {
  const html = await page.locator(`[data-panel="${tabId}"]`).first().innerHTML();
  const normalized = html.replace(/\s+/g, " ").trim();
  return { html: normalized, hash: createHash("sha256").update(normalized).digest("hex") };
}

test.afterAll(() => {
  if (!RECORD) return;
  const payload = {
    baseSha: process.env.E2E_BASE_SHA ?? "",
    note: "sha256 of whitespace-normalized innerHTML of every visible panel, before (pass 0) and after (pass 1) one state commit",
    values: recorded
  };
  writeFileSync(BASELINE_PATH, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
});

for (const hero of HEROES) {
  test(`panel markup is identical to the recorded baseline (${hero})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const sink = createSink();
    await openHero(page, hero, sink);
    const tabIds = await visibleTabIds(page);
    const baseline = readBaseline().values;
    for (const pass of [0, 1]) {
      if (pass === 1) expect(await commitProbe(page, 1), "commit status").toBe("applied");
      for (const tabId of tabIds) {
        await openTab(page, tabId);
        const { html, hash } = await panelHash(page, tabId);
        const key = `${hero}|${tabId}|${pass}`;
        if (RECORD) {
          recorded[key] = hash;
        } else {
          if (baseline[key] !== hash) {
            await test.info().attach(`${key}.html`, { body: html, contentType: "text/html" });
          }
          expect(hash, `markup hash of ${key}`).toBe(baseline[key]);
        }
      }
    }
    expectCleanSink(sink);
  });
}
