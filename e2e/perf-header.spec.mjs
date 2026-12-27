import { test } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { createSink, openHero } from "./helpers.mjs";
import { openTab, visibleTabIds } from "./probe.mjs";

const LABEL = process.env.PERF_LABEL;
const THROTTLE = Number(process.env.PERF_THROTTLE ?? 4);
const PLAN = [
  { hero: "aurelia", tabs: ["spells", "inventory"] },
  { hero: "edvin-kholt", tabs: ["spells", "inventory"] },
  { hero: "sara-velaris", tabs: ["techniques", "inventory"] },
];
const CSS_BLUR = ".topbar { backdrop-filter: none !important; -webkit-backdrop-filter: none !important; }";
const CSS_ART = ".topbar.card { background-image: none !important; }";
const CSS_MOTION = ".topbar, .topbar * { transition: none !important; }";
const VARIANTS = {
  base: { css: "", dropScroll: false },
  noBlur: { css: CSS_BLUR, dropScroll: false },
  noArt: { css: CSS_ART, dropScroll: false },
  noTransitions: { css: CSS_MOTION, dropScroll: false },
  noScrollListeners: { css: "", dropScroll: true },
  allOff: { css: `${CSS_BLUR} ${CSS_ART} ${CSS_MOTION}`, dropScroll: true },
};
const STEPS = 45;
const STEP_PX = 40;
const rows = [];

test.skip(!LABEL, "set PERF_LABEL (for example base1) to run the measurement");
test.describe.configure({ mode: "serial" });

function percentile(sorted, fraction) {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))];
}

async function metrics(client) {
  const { metrics: list } = await client.send("Performance.getMetrics");
  return Object.fromEntries(list.map((entry) => [entry.name, entry.value]));
}

test.afterAll(() => {
  if (!LABEL) return;
  mkdirSync("perf-results", { recursive: true });
  writeFileSync(`perf-results/perf-header-${LABEL}.json`, `${JSON.stringify({ label: LABEL, throttle: THROTTLE, rows }, null, 2)}\n`, "utf8");
  console.log(`perf-results/perf-header-${LABEL}.json written`);
  console.table(rows);
});

for (const { hero, tabs } of PLAN) {
  test(`header scroll cost on ${tabs.join(" and ")} (${hero})`, async ({ context }) => {
    test.setTimeout(900000);
    for (const tabId of tabs) {
      for (const [variant, config] of Object.entries(VARIANTS)) {
        const page = await context.newPage();
        const client = await context.newCDPSession(page);
        await client.send("Performance.enable");
        await page.setViewportSize({ width: 1440, height: 900 });
        if (config.dropScroll) {
          await page.addInitScript(() => {
            const original = window.addEventListener.bind(window);
            window.addEventListener = (type, ...rest) => (type === "scroll" ? undefined : original(type, ...rest));
          });
        }
        const sink = createSink();
        await openHero(page, hero, sink);
        if (!(await visibleTabIds(page)).includes(tabId)) {
          await page.close();
          continue;
        }
        if (config.css) await page.addStyleTag({ content: config.css });
        await openTab(page, tabId);
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.waitForTimeout(800);
        await client.send("Emulation.setCPUThrottlingRate", { rate: THROTTLE });
        const range = await page.evaluate(() => Math.round(document.documentElement.scrollHeight - window.innerHeight));
        await page.evaluate(() => {
          window.__frames = [];
          window.__flips = 0;
          window.__long = 0;
          const bar = document.querySelector(".topbar");
          new MutationObserver(() => { window.__flips += 1; }).observe(bar, { attributes: true, attributeFilter: ["data-compact"] });
          new PerformanceObserver((list) => { window.__long += list.getEntries().length; }).observe({ type: "longtask", buffered: false });
          let last = performance.now();
          const tick = (now) => {
            window.__frames.push(now - last);
            last = now;
            window.__raf = requestAnimationFrame(tick);
          };
          window.__raf = requestAnimationFrame(tick);
        });
        const before = await metrics(client);
        await page.mouse.move(720, 500);
        for (let index = 0; index < STEPS; index += 1) {
          await page.mouse.wheel(0, STEP_PX);
          await page.waitForTimeout(16);
        }
        for (let index = 0; index < STEPS; index += 1) {
          await page.mouse.wheel(0, -STEP_PX);
          await page.waitForTimeout(16);
        }
        await page.waitForTimeout(500);
        const after = await metrics(client);
        const raw = await page.evaluate(() => {
          cancelAnimationFrame(window.__raf);
          return { frames: window.__frames.slice(1), flips: window.__flips, longTasks: window.__long };
        });
        const sorted = [...raw.frames].sort((left, right) => left - right);
        const delta = (name) => Math.round((after[name] - before[name]) * 1000);
        rows.push({
          label: LABEL,
          hero,
          tab: tabId,
          variant,
          range,
          frames: sorted.length,
          p50: Math.round(percentile(sorted, 0.5) * 10) / 10,
          p95: Math.round(percentile(sorted, 0.95) * 10) / 10,
          p99: Math.round(percentile(sorted, 0.99) * 10) / 10,
          max: Math.round(sorted[sorted.length - 1] * 10) / 10,
          over33: sorted.filter((value) => value > 33.4).length,
          over50: sorted.filter((value) => value > 50).length,
          flips: raw.flips,
          longTasks: raw.longTasks,
          taskMs: delta("TaskDuration"),
          styleMs: delta("RecalcStyleDuration"),
          layoutMs: delta("LayoutDuration"),
          scriptMs: delta("ScriptDuration"),
        });
        await page.close();
      }
    }
  });
}
