import { test, expect } from "@playwright/test";
import { createSink, openHero, expectCleanSink } from "./helpers.mjs";
import { commitProbe, installObserver, openTab, readMutations, visibleTabIds } from "./probe.mjs";

const HEROES = ["aurelia", "edvin-kholt"];

for (const hero of HEROES) {
  test(`a state commit renders only the active panel (${hero})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const sink = createSink();
    await openHero(page, hero, sink);
    const tabIds = await visibleTabIds(page);
    expect(tabIds.length, "visible tabs").toBeGreaterThan(1);
    let probe = 0;
    for (const tabId of tabIds) {
      await openTab(page, tabId);
      await installObserver(page);
      probe += 1;
      expect(await commitProbe(page, probe), `commit status on ${tabId}`).toBe("applied");
      const mutations = await readMutations(page);
      const foreign = Object.entries(mutations).filter(([panel, count]) => panel !== tabId && count > 0);
      expect(foreign, `mutations outside the active panel ${tabId}`).toEqual([]);
    }
    expectCleanSink(sink);
  });

  test(`a hidden panel is rendered when its tab is opened after a commit (${hero})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const sink = createSink();
    await openHero(page, hero, sink);
    const tabIds = await visibleTabIds(page);
    expect(await commitProbe(page, 1), "commit status").toBe("applied");
    for (const tabId of tabIds.slice(1)) {
      await installObserver(page);
      await openTab(page, tabId);
      const mutations = await readMutations(page);
      expect(mutations[tabId] ?? 0, `panel ${tabId} was rendered on activation`).toBeGreaterThan(0);
      const html = await page.locator(`[data-panel="${tabId}"]`).first().innerHTML();
      expect(html.trim().length, `panel ${tabId} has content`).toBeGreaterThan(0);
    }
    expectCleanSink(sink);
  });
}

test("switching characters never leaves stale panels", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const sink = createSink();
  const bar = await openHero(page, "aurelia", sink);
  for (const tabId of await visibleTabIds(page)) await openTab(page, tabId);
  for (const [next, foreign, name] of [["edvin-kholt", "Аурелия", /Эдвин/], ["aurelia", "Эдвин", /Аурелия/]]) {
    await bar.locator("details.service-menu > summary").click();
    await page.locator('[data-app-action="choose-characters"]').click();
    await page.locator(`.character-picker__button[data-hero="${next}"]`).click();
    await expect(page.locator("#heroName")).toHaveText(name);
    const tabIds = await visibleTabIds(page);
    expect(tabIds.length, `visible tabs of ${next}`).toBeGreaterThan(1);
    for (const tabId of tabIds) {
      await openTab(page, tabId);
      const html = await page.locator(`[data-panel="${tabId}"]`).first().innerHTML();
      expect(html, `${foreign} markup in ${next} panel ${tabId}`).not.toContain(foreign);
    }
  }
  expectCleanSink(sink);
});
