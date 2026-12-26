import { test, expect } from "@playwright/test";
import { createSink, openHero, expectCleanSink } from "./helpers.mjs";
import { openTab, visibleTabIds } from "./probe.mjs";

const HEROES = ["aurelia", "sara-velaris", "edvin-kholt"];
const WIDTHS = [1100, 1280, 1440, 1920];
const HEIGHT = 900;
const MIN_SCROLL_RANGE = 400;
const MIN_TAG_GAP = 8;

for (const hero of HEROES) {
  test(`chapter titles are not clipped and keep clear of the tags (${hero})`, async ({ page }) => {
    test.setTimeout(240000);
    await page.setViewportSize({ width: WIDTHS[0], height: HEIGHT });
    const sink = createSink();
    await openHero(page, hero, sink);
    const tabIds = await visibleTabIds(page);
    const table = [];
    const failures = [];
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: HEIGHT });
      for (const tabId of tabIds) {
        await openTab(page, tabId);
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.waitForTimeout(500);
        const row = await page.evaluate(() => {
          const bar = document.querySelector(".topbar");
          if (bar.hasAttribute("data-compact")) return null;
          const title = bar.querySelector(".mast-title");
          const range = document.createRange();
          range.selectNodeContents(title);
          const text = range.getBoundingClientRect();
          const rights = [...bar.querySelectorAll(".sara-head__tags .tag")]
            .map((tag) => tag.getBoundingClientRect())
            .filter((box) => box.width > 0 && box.bottom > text.top && box.top < text.bottom)
            .map((box) => box.right);
          return { text: title.textContent.trim(), clipped: title.scrollWidth > title.clientWidth + 1, gap: rights.length ? Math.round(text.left - Math.max(...rights)) : 999 };
        });
        if (!row) continue;
        table.push({ hero, width, tab: tabId, ...row });
        if (row.clipped) failures.push(`${width} ${tabId}: title "${row.text}" is clipped`);
        if (row.gap < MIN_TAG_GAP) failures.push(`${width} ${tabId}: title "${row.text}" is ${row.gap}px from the tags`);
      }
    }
    console.table(table);
    expect(failures, "chapter title problems").toEqual([]);
    expectCleanSink(sink);
  });

  test(`the compact masthead keeps avatar, name, tabs and buttons apart (${hero})`, async ({ page }) => {
    test.setTimeout(240000);
    await page.setViewportSize({ width: WIDTHS[0], height: HEIGHT });
    const sink = createSink();
    await openHero(page, hero, sink);
    let longTab = null;
    for (const tabId of await visibleTabIds(page)) {
      await openTab(page, tabId);
      if (await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight) >= MIN_SCROLL_RANGE) {
        longTab = tabId;
        break;
      }
    }
    expect(longTab, "a tab with a scroll range of at least 400px").not.toBeNull();
    const table = [];
    const failures = [];
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: HEIGHT });
      await openTab(page, longTab);
      await page.evaluate(() => window.scrollTo(0, 300));
      await page.waitForTimeout(700);
      const row = await page.evaluate(() => {
        const bar = document.querySelector(".topbar");
        if (!bar.hasAttribute("data-compact")) return null;
        const box = (selector) => document.querySelector(selector).getBoundingClientRect();
        const avatar = box(".topbar .sara-head__ava");
        const name = box("#heroName");
        const nav = box(".topbar > nav.tabs");
        const rest = box(".topbar .rest-menu__summary");
        const service = box(".topbar .service-menu__summary");
        return {
          avatarToName: Math.round(name.left - avatar.right),
          nameToNav: Math.round(nav.left - name.right),
          navToRest: Math.round(rest.left - nav.right),
          restToService: Math.round(service.left - rest.right),
          nav: Math.round(nav.width),
        };
      });
      if (!row) continue;
      table.push({ hero, width, ...row });
      for (const key of ["avatarToName", "nameToNav", "navToRest", "restToService"]) {
        if (row[key] < 0) failures.push(`${width}: ${key} overlaps by ${-row[key]}px`);
      }
    }
    console.table(table);
    expect(failures, "compact masthead overlaps").toEqual([]);
    expectCleanSink(sink);
  });
}
