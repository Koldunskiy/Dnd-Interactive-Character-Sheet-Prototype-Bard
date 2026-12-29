import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { createSink, openHero } from "./helpers.mjs";
import { commitProbe, installObserver, openTab, readMutations, visibleTabIds } from "./probe.mjs";

const LABEL = process.env.PERF_LABEL;
const HEROES = ["aurelia", "sara-velaris", "edvin-kholt"];
const COMMITS = 20;
const LOAD_RUNS = 3;
const NETWORK = { offline: false, latency: 150, downloadThroughput: 900000, uploadThroughput: 93750 };
const commitRows = [];
const loadRows = [];

test.skip(!LABEL, "set PERF_LABEL (for example before or after) to run the measurement");
test.describe.configure({ mode: "serial" });

async function metrics(client) {
  const { metrics: list } = await client.send("Performance.getMetrics");
  return Object.fromEntries(list.map((entry) => [entry.name, entry.value]));
}

function median(values) {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.floor(sorted.length / 2)];
}

test.afterAll(() => {
  if (!LABEL) return;
  mkdirSync("perf-results", { recursive: true });
  const payload = { label: LABEL, commits: commitRows, loads: loadRows };
  writeFileSync(`perf-results/perf-${LABEL}.json`, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  console.log(`perf-results/perf-${LABEL}.json written`);
  console.table(commitRows);
  console.table(loadRows);
});

for (const hero of HEROES) {
  test(`render cost per commit on every tab (${hero})`, async ({ page, context }) => {
    test.setTimeout(240000);
    await page.setViewportSize({ width: 390, height: 844 });
    const client = await context.newCDPSession(page);
    await client.send("Performance.enable");
    await client.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    const sink = createSink();
    await openHero(page, hero, sink);
    const tabIds = await visibleTabIds(page);
    let probe = 0;
    for (const tabId of tabIds) {
      await openTab(page, tabId);
      await installObserver(page);
      const before = await metrics(client);
      for (let index = 0; index < COMMITS; index += 1) {
        probe += 1;
        expect(await commitProbe(page, probe)).toBe("applied");
      }
      const after = await metrics(client);
      const mutations = await readMutations(page);
      const perCommit = (name) => Math.round(((after[name] - before[name]) * 1000) / COMMITS * 100) / 100;
      commitRows.push({
        label: LABEL,
        hero,
        tab: tabId,
        taskMs: perCommit("TaskDuration"),
        scriptMs: perCommit("ScriptDuration"),
        layoutMs: perCommit("LayoutDuration"),
        styleMs: perCommit("RecalcStyleDuration"),
        mutationsPerCommit: Math.round(Object.values(mutations).reduce((sum, count) => sum + count, 0) / COMMITS),
        domNodes: after.Nodes
      });
    }
  });

  test(`cold load under a throttled network and CPU (${hero})`, async ({ browser }) => {
    test.setTimeout(240000);
    const pickerTimes = [];
    const sheetTimes = [];
    let resources = 0;
    for (let run = 0; run < LOAD_RUNS; run += 1) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "ru-RU" });
      const page = await context.newPage();
      const client = await context.newCDPSession(page);
      await client.send("Network.enable");
      await client.send("Network.emulateNetworkConditions", NETWORK);
      await client.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      const sink = createSink();
      const start = Date.now();
      await page.route("**/*", (route) => {
        const url = route.request().url();
        if (/^(http:\/\/127\.0\.0\.1:4173\/|data:|blob:)/.test(url)) return route.continue();
        sink.external.push(url);
        return route.abort();
      });
      await page.goto("/index.html", { waitUntil: "commit" });
      const pick = page.locator(`.character-picker__button[data-hero="${hero}"]`);
      await pick.waitFor({ state: "visible", timeout: 120000 });
      pickerTimes.push(Date.now() - start);
      await pick.click();
      await page.locator("header.topbar").waitFor({ state: "visible", timeout: 120000 });
      sheetTimes.push(Date.now() - start);
      resources = await page.evaluate(() => performance.getEntriesByType("resource").length);
      expect(sink.external, "external requests").toEqual([]);
      await context.close();
    }
    loadRows.push({
      label: LABEL,
      hero,
      pickerMsMedian: median(pickerTimes),
      sheetMsMedian: median(sheetTimes),
      pickerMsRuns: pickerTimes.join("/"),
      sheetMsRuns: sheetTimes.join("/"),
      resources
    });
  });
}
