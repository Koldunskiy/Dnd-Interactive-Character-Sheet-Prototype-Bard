import { test, expect } from "@playwright/test";
import {
  aurelia,
  createServer,
  firstDevice,
  getValue,
  login,
  openDevice,
  reopenAurelia,
  setValue
} from "./sync-mock.mjs";

async function conflictOnSecondDevice(browser, server) {
  const first = await firstDevice(browser, server);
  const second = await openDevice(browser, server, "sara-velaris");
  await login(second.page, "daniel");
  await expect.poll(() => server.characters.size, { timeout: 10000 }).toBe(2);
  await reopenAurelia(second.page);
  await expect.poll(() => getValue(second.page, "combat.hp.current"), { timeout: 10000 }).toBe(7);
  second.control.down = true;
  await setValue(second.page, "combat.hp.current", 5);
  await setValue(first.page, "combat.hp.current", 9);
  await expect.poll(() => aurelia(server).data.combat.hp.current, { timeout: 10000 }).toBe(9);
  second.control.down = false;
  await expect(second.page.locator("[data-sync-decision]")).toBeVisible({ timeout: 60000 });
  return { first, second };
}

test("G10 (mock API): a critical field changed on both devices asks the user, mine keeps the local value", async ({ browser }) => {
  const server = createServer();
  const { first, second } = await conflictOnSecondDevice(browser, server);
  await expect(second.page.locator("[data-sync-decision] span")).toContainText("Нужно решение по персонажу");
  await second.page.locator("[data-sync-decision-open]").click();
  await expect(second.page.locator("[data-decision-fields] li")).toHaveText([
    "Здоровье (текущее): у вас 5, на сервере 9"
  ]);
  await expect(second.page.locator("[data-decision-pending]")).toContainText("1");
  await second.page.locator("[data-decision-mine]").click();
  await expect(second.page.locator("[data-decision-done]")).toBeVisible();
  await expect.poll(() => aurelia(server).data.combat.hp.current, { timeout: 15000 }).toBe(5);
  expect(await getValue(second.page, "combat.hp.current")).toBe(5);
  await expect(second.page.locator("[data-sync-decision]")).toBeHidden();
  expect(second.sink.pageErrors).toEqual([]);
  await first.context.close();
  await second.context.close();
});

test("W3A: taking the server asks for a second tap and drops the local change", async ({ browser }) => {
  const server = createServer();
  const { first, second } = await conflictOnSecondDevice(browser, server);
  await second.page.locator("[data-sync-decision-open]").click();
  await second.page.locator("[data-decision-theirs]").click();
  await expect(second.page.locator("[data-decision-warning]")).toContainText("будут потеряны");
  expect(aurelia(server).data.combat.hp.current).toBe(9);
  await second.page.locator("[data-decision-confirm]").click();
  await expect(second.page.locator("[data-decision-done]")).toBeVisible();
  await expect.poll(() => getValue(second.page, "combat.hp.current"), { timeout: 15000 }).toBe(9);
  expect(aurelia(server).data.combat.hp.current).toBe(9);
  await expect(second.page.locator("[data-sync-decision]")).toBeHidden();
  expect(second.sink.pageErrors).toEqual([]);
  await first.context.close();
  await second.context.close();
});

test("W3A: a different local sheet of a known character is not overwritten until the user chooses", async ({ browser }) => {
  const server = createServer();
  const first = await firstDevice(browser, server);
  const third = await openDevice(browser, server, "aurelia", { width: 390, height: 780 });
  await setValue(third.page, "combat.hp.current", 50);
  await login(third.page, "daniel");
  await expect(third.page.locator("[data-sync-decision]")).toBeVisible({ timeout: 30000 });
  expect(aurelia(server).data.combat.hp.current).toBe(7);
  await third.page.locator("[data-sync-decision-open]").click();
  await expect(third.page.locator("[data-decision-fields] li")).toHaveText([
    "Здоровье (текущее): у вас 50, на сервере 7"
  ]);
  const size = await third.page.locator("[data-decision-mine]").boundingBox();
  expect(size.height).toBeGreaterThanOrEqual(44);
  await third.page.locator("[data-decision-mine]").click();
  await expect(third.page.locator("[data-decision-done]")).toBeVisible();
  await expect.poll(() => aurelia(server).data.combat.hp.current, { timeout: 15000 }).toBe(50);
  expect(await getValue(third.page, "combat.hp.current")).toBe(50);
  expect(third.sink.pageErrors).toEqual([]);
  await first.context.close();
  await third.context.close();
});

test("W3A: taking the server for a known character replaces the local sheet", async ({ browser }) => {
  const server = createServer();
  const first = await firstDevice(browser, server);
  const third = await openDevice(browser, server, "aurelia");
  await setValue(third.page, "combat.hp.current", 50);
  await login(third.page, "daniel");
  await expect(third.page.locator("[data-sync-decision]")).toBeVisible({ timeout: 30000 });
  await third.page.locator("[data-sync-decision-open]").click();
  await third.page.locator("[data-decision-theirs]").click();
  await third.page.locator("[data-decision-confirm]").click();
  await expect(third.page.locator("[data-decision-done]")).toBeVisible();
  await expect.poll(() => getValue(third.page, "combat.hp.current"), { timeout: 15000 }).toBe(7);
  expect(aurelia(server).data.combat.hp.current).toBe(7);
  expect(third.sink.pageErrors).toEqual([]);
  await first.context.close();
  await third.context.close();
});

test("W3A: an identical local sheet is settled silently without asking", async ({ browser }) => {
  const server = createServer();
  const first = await openDevice(browser, server, "aurelia");
  await login(first.page, "daniel");
  await expect.poll(() => aurelia(server)?.version, { timeout: 10000 }).toBe(1);
  const third = await openDevice(browser, server, "aurelia");
  await login(third.page, "daniel");
  await expect
    .poll(
      () =>
        third.page.evaluate(() =>
          import("/scripts/sync/local-store.js").then(async ({ openLocalStore }) => {
            const store = await openLocalStore();
            const records = await store.listCharacters();
            store.close();
            return records.map((record) => record.baseVersion);
          })
        ),
      { timeout: 15000 }
    )
    .toEqual([1]);
  await expect(third.page.locator("[data-sync-decision]")).toBeHidden();
  await setValue(third.page, "combat.hp.current", 3);
  await expect.poll(() => aurelia(server).data.combat.hp.current, { timeout: 15000 }).toBe(3);
  expect(third.sink.pageErrors).toEqual([]);
  await first.context.close();
  await third.context.close();
});
