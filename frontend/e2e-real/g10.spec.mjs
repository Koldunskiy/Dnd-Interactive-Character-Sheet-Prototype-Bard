import { test, expect } from "@playwright/test";
import { createSink, openHero } from "../e2e/helpers.mjs";
import { getValue, login, reopenAurelia, setValue } from "../e2e/sync-mock.mjs";

const API = "http://127.0.0.1:8000/api/v1";
const PASSWORD = "secret-pass-123";
const POLL = { timeout: 15000 };

async function openDevice(browser, heroId) {
  const context = await browser.newContext({ viewport: { width: 1000, height: 800 } });
  const page = await context.newPage();
  const sink = createSink();
  const control = { down: false };
  await openHero(page, heroId, sink);
  await page.route(`${API}/**`, (route) => (control.down ? route.abort() : route.continue()));
  return { page, sink, context, control };
}

async function serverView(request, username) {
  const response = await request.post(`${API}/auth/login`, {
    data: { username, password: PASSWORD },
    headers: { "X-Client": "mobile" }
  });
  expect(response.status()).toBe(200);
  const { access_token: token } = await response.json();
  const items = async () => {
    const pulled = await request.get(`${API}/sync/pull?cursor=0&limit=200`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    expect(pulled.status()).toBe(200);
    return (await pulled.json()).items;
  };
  return {
    count: async () => (await items()).length,
    aurelia: async () => (await items()).find((item) => item.client_key === "aurelia")
  };
}

test("G10: sign in, edit offline, sync, conflict and resolution on the real API", async ({
  browser,
  request
}) => {
  const username = `g10_${Date.now().toString(36)}`;
  const registered = await request.post(`${API}/auth/register`, {
    data: { username, password: PASSWORD }
  });
  expect(registered.status()).toBe(201);
  const server = await serverView(request, username);
  const opened = [];
  try {
    const first = await openDevice(browser, "aurelia");
    opened.push(first);
    await login(first.page, username);
    await expect.poll(async () => (await server.aurelia())?.version, POLL).toBe(1);
    await setValue(first.page, "combat.hp.current", 7);
    await expect.poll(async () => (await server.aurelia())?.data.combat.hp.current, POLL).toBe(7);

    const second = await openDevice(browser, "sara-velaris");
    opened.push(second);
    await login(second.page, username);
    await expect.poll(() => server.count(), POLL).toBeGreaterThanOrEqual(2);
    await reopenAurelia(second.page);
    await expect.poll(() => getValue(second.page, "combat.hp.current"), POLL).toBe(7);

    second.control.down = true;
    await setValue(second.page, "combat.hp.current", 5);
    await setValue(first.page, "combat.hp.current", 9);
    await expect.poll(async () => (await server.aurelia())?.data.combat.hp.current, POLL).toBe(9);
    const versionBefore = (await server.aurelia()).version;

    second.control.down = false;
    await second.page.evaluate(() => globalThis.dispatchEvent(new globalThis.Event("online")));
    await expect(second.page.locator("[data-sync-decision]")).toBeVisible({ timeout: 60000 });
    await second.page.locator("[data-sync-decision-open]").click();
    await expect(second.page.locator("[data-decision-fields] li")).toHaveText([
      "Здоровье (текущее): у вас 5, на сервере 9"
    ]);
    await second.page.locator("[data-decision-mine]").click();
    await expect(second.page.locator("[data-decision-done]")).toBeVisible();

    await expect.poll(async () => (await server.aurelia())?.data.combat.hp.current, POLL).toBe(5);
    expect((await server.aurelia()).version).toBeGreaterThan(versionBefore);
    expect(await getValue(second.page, "combat.hp.current")).toBe(5);
    await expect(second.page.locator("[data-sync-decision]")).toBeHidden();
    expect(first.sink.pageErrors).toEqual([]);
    expect(second.sink.pageErrors).toEqual([]);
  } finally {
    for (const device of opened) await device.context.close();
  }
});
