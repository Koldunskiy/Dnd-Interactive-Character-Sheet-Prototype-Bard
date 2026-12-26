import { test, expect } from "@playwright/test";
import { createSink, openHero, expectCleanSink } from "./helpers.mjs";
import { openTab, visibleTabIds } from "./probe.mjs";

const HEROES = ["aurelia", "sara-velaris", "edvin-kholt"];
const VIEWPORTS = [{ width: 1440, height: 900 }, { width: 1000, height: 800 }];
const MIN_CONTRAST = 4.5;
const HIDE_TEXT = ".topbar .tab-btn__label, .topbar .tab-btn__icon, .topbar .mast-title { color: transparent !important; text-shadow: none !important; }";

async function measure(page, viewport) {
  const items = await page.evaluate(() => {
    const out = [];
    for (const element of document.querySelectorAll(".topbar .tab-btn__label, .topbar .mast-title")) {
      const box = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      if (!box.width || !box.height || style.visibility === "hidden") continue;
      const kind = element.classList.contains("mast-title") ? "title" : element.closest(".is-active") ? "tab-active" : "tab";
      out.push({ kind, text: element.textContent.trim(), x: box.x, y: box.y, w: Math.min(box.width, 800), h: box.height, color: style.color });
    }
    return out;
  });
  const style = await page.addStyleTag({ content: HIDE_TEXT });
  await page.mouse.move(1, viewport.height - 1);
  const png = await page.screenshot();
  await style.evaluate((node) => node.remove());
  return page.evaluate(async ({ items: list, b64 }) => {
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
      if (!match) throw new Error(`unsupported text color: ${item.color}`);
      const text = luminance(Number(match[1]), Number(match[2]), Number(match[3]));
      const x = Math.max(0, Math.floor(item.x));
      const y = Math.max(0, Math.floor(item.y));
      const w = Math.max(1, Math.min(Math.floor(item.w), image.width - x));
      const h = Math.max(1, Math.min(Math.floor(item.h), image.height - y));
      const data = context.getImageData(x, y, w, h).data;
      const values = [];
      for (let index = 0; index < data.length; index += 4) values.push(luminance(data[index], data[index + 1], data[index + 2]));
      values.sort((left, right) => left - right);
      const background = text > 0.5 ? values[Math.floor(values.length * 0.95)] : values[Math.floor(values.length * 0.05)];
      const high = Math.max(text, background);
      const low = Math.min(text, background);
      return { kind: item.kind, text: item.text, contrast: Math.round(((high + 0.05) / (low + 0.05)) * 100) / 100 };
    });
  }, { items, b64: png.toString("base64") });
}

for (const hero of HEROES) {
  for (const viewport of VIEWPORTS) {
    test(`header tab labels and the chapter title are readable over the chapter art (${hero} ${viewport.width}x${viewport.height})`, async ({ page }) => {
      test.setTimeout(180000);
      await page.setViewportSize(viewport);
      const sink = createSink();
      await openHero(page, hero, sink);
      const rows = [];
      for (const tabId of await visibleTabIds(page)) {
        await openTab(page, tabId);
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.waitForTimeout(700);
        for (const item of await measure(page, viewport)) rows.push({ hero, viewport: `${viewport.width}x${viewport.height}`, tab: tabId, ...item });
      }
      console.table(rows);
      expect(rows.length, "measured labels").toBeGreaterThan(0);
      const weak = rows.filter((row) => row.contrast < MIN_CONTRAST);
      expect(weak, `labels below ${MIN_CONTRAST}:1`).toEqual([]);
      expectCleanSink(sink);
    });
  }
}
