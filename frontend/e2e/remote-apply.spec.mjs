import { test, expect } from "@playwright/test";
import { createSink, openHero } from "./helpers.mjs";

const API = "http://127.0.0.1:8000";
const CORS = {
  "access-control-allow-origin": "http://127.0.0.1:4173",
  "access-control-allow-credentials": "true",
  "access-control-allow-headers": "authorization,content-type,x-client,x-request-id,idempotency-key",
  "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS"
};

function createServer() {
  return { characters: new Map(), seq: 0 };
}

function setPointer(document, path, value, op) {
  const tokens = path
    .split("/")
    .slice(1)
    .map((token) => token.replaceAll("~1", "/").replaceAll("~0", "~"));
  let target = document;
  for (const token of tokens.slice(0, -1)) target = target[token];
  const last = tokens.at(-1);
  if (op === "remove") delete target[last];
  else target[last] = value;
}

function publicView(character) {
  const { id, client_key: key, name, version, change_seq: seq, data, schema_version: schema } = character;
  return { id, client_key: key, name, version, change_seq: seq, data, schema_version: schema, deleted: false };
}

async function attachServer(page, server) {
  await page.route(`${API}/api/v1/**`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const url = new URL(request.url());
    const path = url.pathname.replace("/api/v1", "");
    const body = request.postDataJSON();
    const reply = (status, payload) =>
      route.fulfill({
        status,
        headers: { ...CORS, "content-type": "application/json" },
        body: JSON.stringify(payload)
      });
    if (path === "/auth/login") return reply(200, { access_token: "tok", expires_in: 900 });
    if (path === "/auth/register") return reply(201, { id: "u1", username: body.username });
    if (path === "/auth/logout") return route.fulfill({ status: 204, headers: CORS });
    if (path === "/auth/refresh") {
      return reply(401, { error: { code: "unauthorized", message: "x" } });
    }
    if (path === "/sync/pull") {
      const cursor = Number(url.searchParams.get("cursor"));
      const items = [...server.characters.values()]
        .filter((item) => item.change_seq > cursor)
        .sort((left, right) => left.change_seq - right.change_seq)
        .map(publicView);
      const next = items.reduce((max, item) => Math.max(max, item.change_seq), cursor);
      return reply(200, { items, next_cursor: next, has_more: false });
    }
    if (path === "/characters") {
      const existing = [...server.characters.values()].find((item) => item.client_key === body.client_key);
      if (existing) return reply(200, publicView(existing));
      server.seq += 1;
      const created = {
        id: body.id,
        client_key: body.client_key,
        name: body.name,
        version: 1,
        change_seq: server.seq,
        data: body.data,
        schema_version: body.schema_version
      };
      server.characters.set(created.id, created);
      return reply(201, publicView(created));
    }
    if (path === "/sync/push") {
      const results = body.changes.map((change) => {
        const character = server.characters.get(change.character_id);
        if (!character) {
          return { op_id: change.op_id, status: "rejected", error: { code: "not_found", message: "x" } };
        }
        for (const entry of change.patch) setPointer(character.data, entry.path, entry.value, entry.op);
        const rebased = change.base_version !== character.version;
        server.seq += 1;
        character.version += 1;
        character.change_seq = server.seq;
        return {
          op_id: change.op_id,
          status: "applied",
          version: character.version,
          change_seq: character.change_seq,
          rebased
        };
      });
      return reply(200, { results });
    }
    return reply(404, { error: { code: "not_found", message: path } });
  });
}

const setValue = (page, path, value) =>
  page.evaluate(([key, next]) => import("/scripts/state.js").then((state) => state.setValue(key, next)), [
    path,
    value
  ]);
const getValue = (page, path) =>
  page.evaluate((key) => import("/scripts/state.js").then((state) => state.getValue(key)), path);

async function login(page, username) {
  await page.locator("details.service-menu > summary").click();
  await page.locator("[data-account-open]").click();
  await page.locator('[data-account-field="username"]').fill(username);
  await page.locator('[data-account-field="password"]').fill("secret-pass-123");
  await page.locator("[data-account-submit]").click();
  await expect(page.locator("[data-account-dialog]")).toHaveCount(0);
}

async function openDevice(browser, server, heroId) {
  const context = await browser.newContext({ viewport: { width: 1000, height: 800 } });
  const page = await context.newPage();
  const sink = createSink();
  await openHero(page, heroId, sink);
  await attachServer(page, server);
  return { page, sink, context };
}

const aurelia = (server) => [...server.characters.values()].find((item) => item.client_key === "aurelia");

async function firstDevice(browser, server) {
  const device = await openDevice(browser, server, "aurelia");
  await login(device.page, "daniel");
  await expect.poll(() => aurelia(server)?.version, { timeout: 10000 }).toBe(1);
  await setValue(device.page, "combat.hp.current", 7);
  await expect.poll(() => aurelia(server)?.data.combat.hp.current, { timeout: 10000 }).toBe(7);
  return device;
}

async function reopenAurelia(page) {
  await page.locator("details.service-menu > summary").click();
  await page.locator("[data-app-action='choose-characters']").click();
  await page.locator('.character-picker__button[data-hero="aurelia"]').click();
  await expect(page.locator("header.topbar")).toBeVisible();
}

test("W1B: a second device applies the first device's changes when it opens the character", async ({ browser }) => {
  const server = createServer();
  const first = await firstDevice(browser, server);
  const second = await openDevice(browser, server, "sara-velaris");
  await login(second.page, "daniel");
  await expect
    .poll(
      () =>
        second.page.evaluate(() =>
          import("/scripts/sync/local-store.js").then(async ({ openLocalStore }) => {
            const store = await openLocalStore();
            const marked = await store.getMeta("sync.remote", []);
            store.close();
            return marked.length;
          })
        ),
      { timeout: 10000 }
    )
    .toBeGreaterThan(0);
  await reopenAurelia(second.page);
  await expect.poll(() => getValue(second.page, "combat.hp.current")).toBe(7);
  await expect(second.page.locator("[data-sync-update]")).toBeHidden();
  expect(second.sink.pageErrors).toEqual([]);
  await first.context.close();
  await second.context.close();
});

test("W1B: a change made later on another device shows a banner and the button applies it", async ({ browser }) => {
  const server = createServer();
  const first = await firstDevice(browser, server);
  const second = await openDevice(browser, server, "sara-velaris");
  await login(second.page, "daniel");
  await expect.poll(() => server.characters.size, { timeout: 10000 }).toBe(2);
  await reopenAurelia(second.page);
  await expect.poll(() => getValue(second.page, "combat.hp.current"), { timeout: 10000 }).toBe(7);
  await setValue(first.page, "combat.hp.current", 3);
  await expect.poll(() => aurelia(server).data.combat.hp.current, { timeout: 10000 }).toBe(3);
  await setValue(second.page, "profile.name", "Aurelia B");
  await expect(second.page.locator("[data-sync-update]")).toBeVisible({ timeout: 10000 });
  expect(await getValue(second.page, "combat.hp.current")).toBe(7);
  await second.page.locator("[data-sync-update-apply]").click();
  await expect.poll(() => getValue(second.page, "combat.hp.current")).toBe(3);
  expect(await getValue(second.page, "profile.name")).toBe("Aurelia B");
  await expect(second.page.locator("[data-sync-update]")).toBeHidden();
  await expect.poll(() => aurelia(server).data.profile.name, { timeout: 10000 }).toBe("Aurelia B");
  expect(second.sink.pageErrors).toEqual([]);
  await first.context.close();
  await second.context.close();
});

test("W1B: a character that already exists on the server is not overwritten and is reported", async ({ browser }) => {
  const server = createServer();
  const first = await firstDevice(browser, server);
  const third = await openDevice(browser, server, "aurelia");
  await setValue(third.page, "combat.hp.current", 50);
  await login(third.page, "daniel");
  await third.page.locator("details.service-menu > summary").click();
  await third.page.locator("[data-account-open]").click();
  await expect(third.page.locator("[data-account-sync-notice]")).toContainText("Нужно решение по персонажу", {
    timeout: 10000
  });
  expect(await getValue(third.page, "combat.hp.current")).toBe(50);
  expect(aurelia(server).data.combat.hp.current).toBe(7);
  expect(third.sink.pageErrors).toEqual([]);
  await first.context.close();
  await third.context.close();
});
