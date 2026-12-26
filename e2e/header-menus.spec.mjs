import { test, expect } from "@playwright/test";
import { createSink, openHero, expectCleanSink } from "./helpers.mjs";
import { openTab, visibleTabIds } from "./probe.mjs";

const HEROES = ["aurelia", "sara-velaris", "edvin-kholt"];
const VIEWPORTS = [{ width: 1440, height: 900 }, { width: 1000, height: 800 }];
const SETTLE_MS = 450;
const MIN_SCROLL_RANGE = 400;
const MIN_CONTRAST = 4.5;
const MENUS = [
  { name: "rest", summary: ".topbar .rest-menu__summary", content: ".topbar .rest-menu__content" },
  { name: "service", summary: ".topbar .service-menu__summary", content: ".topbar .service-menu__content" },
];
const HIDE_ICONS = ".topbar .rest-menu__summary, .topbar .service-menu__summary { color: transparent !important; } .topbar .rest-menu__summary *, .topbar .service-menu__summary * { visibility: hidden !important; }";

function alphaOf(value) {
  if (value === "transparent") return 0;
  const slash = value.match(/\/\s*([\d.]+%?)\s*\)/);
  if (slash) return slash[1].endsWith("%") ? Number.parseFloat(slash[1]) / 100 : Number.parseFloat(slash[1]);
  const legacy = value.match(/^rgba\(([^)]+)\)/);
  if (legacy) {
    const parts = legacy[1].split(",");
    return parts.length >= 4 ? Number.parseFloat(parts[3]) : 1;
  }
  return 1;
}

async function findLongTab(page) {
  for (const tabId of await visibleTabIds(page)) {
    await openTab(page, tabId);
    const range = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
    if (range >= MIN_SCROLL_RANGE) return tabId;
  }
  return null;
}

async function enterState(page, state) {
  await page.evaluate((y) => window.scrollTo(0, y), state === "compact" ? 300 : 0);
  await page.waitForTimeout(SETTLE_MS + 250);
  const compact = await page.evaluate(() => document.querySelector(".topbar").hasAttribute("data-compact"));
  expect(compact, `masthead state ${state}`).toBe(state === "compact");
}

async function closeMenus(page) {
  await page.evaluate(() => document.querySelectorAll(".topbar details[open]").forEach((node) => node.removeAttribute("open")));
}

async function prepare(page, hero, viewport) {
  await page.setViewportSize(viewport);
  const sink = createSink();
  await openHero(page, hero, sink);
  const tabId = await findLongTab(page);
  expect(tabId, "a tab with a scroll range of at least 400px").not.toBeNull();
  await openTab(page, tabId);
  return sink;
}

for (const hero of HEROES) {
  for (const viewport of VIEWPORTS) {
    test(`header menus open above the header tabs and are opaque (${hero} ${viewport.width}x${viewport.height})`, async ({ page }) => {
      test.setTimeout(180000);
      const sink = await prepare(page, hero, viewport);
      for (const state of ["expanded", "compact"]) {
        await enterState(page, state);
        for (const menu of MENUS) {
          await closeMenus(page);
          await page.locator(menu.summary).click();
          await expect(page.locator(menu.content), `${menu.name} menu visible (${state})`).toBeVisible();
          const probe = await page.evaluate((selector) => {
            const element = document.querySelector(selector);
            const box = element.getBoundingClientRect();
            const style = getComputedStyle(element);
            const points = [[8, 8], [box.width - 8, 8], [8, box.height - 8], [box.width - 8, box.height - 8], [box.width / 2, box.height / 2]]
              .map(([dx, dy]) => [box.x + dx, box.y + dy])
              .filter(([x, y]) => x >= 0 && y >= 0 && x < window.innerWidth && y < window.innerHeight);
            const blocked = [];
            for (const [x, y] of points) {
              const top = document.elementFromPoint(x, y);
              if (!top || !element.contains(top)) blocked.push(`${Math.round(x)},${Math.round(y)} ${top ? `${top.tagName}.${String(top.className).slice(0, 40)}` : "none"}`);
            }
            return { checked: points.length, blocked, background: style.backgroundColor, opacity: style.opacity };
          }, menu.content);
          expect(probe.checked, `${menu.name} menu sample points (${state})`).toBeGreaterThanOrEqual(3);
          expect(probe.blocked, `${menu.name} menu covered by other elements (${state})`).toEqual([]);
          expect(alphaOf(probe.background), `${menu.name} menu background ${probe.background} (${state})`).toBe(1);
          expect(Number(probe.opacity), `${menu.name} menu opacity (${state})`).toBe(1);
        }
        await closeMenus(page);
      }
      expectCleanSink(sink);
    });

    test(`header rest and service buttons are readable over the chapter art (${hero} ${viewport.width}x${viewport.height})`, async ({ page }) => {
      test.setTimeout(180000);
      const sink = await prepare(page, hero, viewport);
      const rows = [];
      for (const state of ["expanded", "compact"]) {
        await enterState(page, state);
        await closeMenus(page);
        const items = await page.evaluate(() => [".topbar .rest-menu__summary", ".topbar .service-menu__summary"].map((selector) => {
          const element = document.querySelector(selector);
          const box = element.getBoundingClientRect();
          return { selector, x: box.x, y: box.y, w: box.width, h: box.height, color: getComputedStyle(element).color };
        }));
        const style = await page.addStyleTag({ content: HIDE_ICONS });
        await page.mouse.move(1, viewport.height - 1);
        const png = await page.screenshot();
        await style.evaluate((node) => node.remove());
        const measured = await page.evaluate(async ({ list, b64 }) => {
          const image = new Image();
          image.src = `data:image/png;base64,${b64}`;
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.width = image.width;
          canvas.height = image.height;
          const context = canvas.getContext("2d");
          context.drawImage(image, 0, 0);
          const channel = (value) => {
            const unit = value / 255;
            return unit <= 0.03928 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4;
          };
          const luminance = (r, g, b) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
          return list.map((item) => {
            const match = item.color.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/);
            if (!match) throw new Error(`unsupported icon color: ${item.color}`);
            const text = luminance(Number(match[1]), Number(match[2]), Number(match[3]));
            const x = Math.max(0, Math.floor(item.x + 10));
            const y = Math.max(0, Math.floor(item.y + 10));
            const w = Math.max(1, Math.min(Math.floor(item.w - 20), image.width - x));
            const h = Math.max(1, Math.min(Math.floor(item.h - 20), image.height - y));
            const data = context.getImageData(x, y, w, h).data;
            const values = [];
            for (let index = 0; index < data.length; index += 4) values.push(luminance(data[index], data[index + 1], data[index + 2]));
            values.sort((left, right) => left - right);
            const background = text > 0.5 ? values[Math.floor(values.length * 0.95)] : values[Math.floor(values.length * 0.05)];
            const high = Math.max(text, background);
            const low = Math.min(text, background);
            return { selector: item.selector, contrast: Math.round(((high + 0.05) / (low + 0.05)) * 100) / 100 };
          });
        }, { list: items, b64: png.toString("base64") });
        for (const row of measured) rows.push({ hero, viewport: `${viewport.width}x${viewport.height}`, state, ...row });
      }
      console.table(rows);
      const weak = rows.filter((row) => row.contrast < MIN_CONTRAST);
      expect(weak, `header buttons below ${MIN_CONTRAST}:1`).toEqual([]);
      expectCleanSink(sink);
    });
  }
}
