import { test } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { createSink, openHero } from "./helpers.mjs";
import { openTab, visibleTabIds } from "./probe.mjs";

const LABEL = process.env.PERF_LABEL;
const THROTTLE = Number(process.env.PERF_THROTTLE ?? 4);
const REPEATS = Number(process.env.PERF_REPEATS ?? 2);
const PLAN = [
  { hero: "aurelia", tabs: ["spells", "inventory"] },
  { hero: "edvin-kholt", tabs: ["spells", "inventory"] },
  { hero: "sara-velaris", tabs: ["techniques", "inventory"] },
];
const CSS_BLUR = ".topbar { backdrop-filter: none !important; -webkit-backdrop-filter: none !important; }";
const CSS_ART = ".topbar.card { background-image: none !important; }";
const CSS_MOTION = ".topbar, .topbar * { transition: none !important; }";
const VARIANTS = {
  base: { css: "", dropScroll: false, dropResize: false, freezeVar: false },
  noBlur: { css: CSS_BLUR, dropScroll: false, dropResize: false, freezeVar: false },
  noArt: { css: CSS_ART, dropScroll: false, dropResize: false, freezeVar: false },
  noTransitions: { css: CSS_MOTION, dropScroll: false, dropResize: false, freezeVar: false },
  noScrollListeners: { css: "", dropScroll: true, dropResize: false, freezeVar: false },
  freezeHeadVar: { css: "", dropScroll: false, dropResize: false, freezeVar: true },
  noResizeObserver: { css: "", dropScroll: false, dropResize: true, freezeVar: false },
  allOff: { css: `${CSS_BLUR} ${CSS_ART} ${CSS_MOTION}`, dropScroll: true, dropResize: false, freezeVar: false },
};
const STEPS = 45;
const STEP_PX = 40;
const NUMERIC = ["p50", "p95", "p99", "max", "over33", "over50", "flips", "longTasks", "taskMs", "styleMs", "layoutMs", "scriptMs"];
const rows = [];

test.skip(!LABEL, "set PERF_LABEL (for example m1) to run the measurement");
test.describe.configure({ mode: "serial" });

function percentile(sorted, fraction) {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))];
}

async function metrics(client) {
  const { metrics: list } = await client.send("Performance.getMetrics");
  return Object.fromEntries(list.map((entry) => [entry.name, entry.value]));
}

function summarize(list) {
  const groups = new Map();
  for (const row of list.filter((entry) => !entry.error)) {
    const key = `${row.hero}|${row.tab}|${row.variant}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const result = [];
  for (const [key, items] of groups) {
    const [hero, tab, variant] = key.split("|");
    const mean = (name) => Math.round((items.reduce((sum, item) => sum + item[name], 0) / items.length) * 10) / 10;
    result.push({ hero, tab, variant, runs: items.length, range: items[0].range, ...Object.fromEntries(NUMERIC.map((name) => [name, mean(name)])) });
  }
  for (const row of result) {
    const base = result.find((entry) => entry.hero === row.hero && entry.tab === row.tab && entry.variant === "base");
    row.styleVsBase = base && base.styleMs ? Math.round((row.styleMs / base.styleMs) * 100) / 100 : null;
    row.over50VsBase = base ? Math.round((row.over50 - base.over50) * 10) / 10 : null;
  }
  return result;
}

test.afterAll(() => {
  if (!LABEL) return;
  mkdirSync("perf-results", { recursive: true });
  const summary = summarize(rows);
  const payload = { label: LABEL, throttle: THROTTLE, repeats: REPEATS, summary, rows };
  writeFileSync(`perf-results/perf-header-${LABEL}.json`, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  console.log(`perf-results/perf-header-${LABEL}.json written`);
  console.table(summary);
  const failed = rows.filter((entry) => entry.error);
  if (failed.length) console.log(`failed runs: ${failed.length}`, failed.map((entry) => `${entry.hero}/${entry.tab}/${entry.variant}: ${entry.error}`));
});

async function measure(browser, baseURL, hero, tabId, variant, config) {
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 } });
  try {
    const page = await context.newPage();
    const client = await context.newCDPSession(page);
    await client.send("Performance.enable");
    await page.addInitScript((flags) => {
      if (flags.dropScroll) {
        const original = window.addEventListener.bind(window);
        window.addEventListener = (type, ...rest) => (type === "scroll" ? undefined : original(type, ...rest));
      }
      if (flags.dropResize) {
        window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
      }
      const originalSet = CSSStyleDeclaration.prototype.setProperty;
      CSSStyleDeclaration.prototype.setProperty = function setProperty(name, ...rest) {
        if (window.__freezeHead && name === "--sx-head-h") return undefined;
        return originalSet.call(this, name, ...rest);
      };
    }, { dropScroll: config.dropScroll, dropResize: config.dropResize });
    await openHero(page, hero, createSink());
    if (!(await visibleTabIds(page)).includes(tabId)) return null;
    if (config.css) await page.addStyleTag({ content: config.css });
    await openTab(page, tabId);
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(800);
    if (config.freezeVar) await page.evaluate(() => { window.__freezeHead = true; });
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
    const round = (value) => Math.round(value * 10) / 10;
    return {
      label: LABEL,
      hero,
      tab: tabId,
      variant,
      range,
      frames: sorted.length,
      p50: round(percentile(sorted, 0.5)),
      p95: round(percentile(sorted, 0.95)),
      p99: round(percentile(sorted, 0.99)),
      max: round(sorted[sorted.length - 1]),
      over33: sorted.filter((value) => value > 33.4).length,
      over50: sorted.filter((value) => value > 50).length,
      flips: raw.flips,
      longTasks: raw.longTasks,
      taskMs: delta("TaskDuration"),
      styleMs: delta("RecalcStyleDuration"),
      layoutMs: delta("LayoutDuration"),
      scriptMs: delta("ScriptDuration"),
    };
  } finally {
    await context.close();
  }
}

for (const { hero, tabs } of PLAN) {
  test(`header scroll cost on ${tabs.join(" and ")} (${hero})`, async ({ browser, baseURL }) => {
    test.setTimeout(1500000);
    for (const tabId of tabs) {
      for (let run = 1; run <= REPEATS; run += 1) {
        for (const [variant, config] of Object.entries(VARIANTS)) {
          try {
            const row = await measure(browser, baseURL, hero, tabId, variant, config);
            if (row) rows.push({ ...row, run });
          } catch (error) {
            rows.push({ label: LABEL, hero, tab: tabId, variant, run, error: String(error).split("\n")[0] });
          }
        }
      }
    }
  });
}
