import { test, expect } from "@playwright/test";
import { createSink, openHero, expectCleanSink } from "./helpers.mjs";

const API = "http://127.0.0.1:8000";
const ORIGIN = "http://127.0.0.1:4173";
const PASSWORD = "secret-pass-123";
const CORS = {
  "access-control-allow-origin": ORIGIN,
  "access-control-allow-credentials": "true",
  "access-control-allow-headers": "authorization,content-type,x-client,x-request-id,idempotency-key",
  "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS"
};

async function mockApi(page, users) {
  const requests = [];
  await page.route(`${API}/api/v1/**`, async (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const path = new URL(request.url()).pathname.replace("/api/v1", "");
    const body = request.postDataJSON();
    requests.push({
      method: request.method(),
      path,
      search: new URL(request.url()).search,
      authorization: request.headers().authorization ?? null
    });
    const reply = (status, payload) =>
      route.fulfill({
        status,
        headers: { ...CORS, "content-type": "application/json" },
        body: JSON.stringify(payload)
      });
    if (path === "/auth/login") {
      if (users[body.username] === body.password) {
        return reply(200, { access_token: `tok-${body.username}`, expires_in: 900 });
      }
      return reply(401, { error: { code: "invalid_credentials", message: "x" } });
    }
    if (path === "/auth/register") {
      if (users[body.username] !== undefined) {
        return reply(409, { error: { code: "username_taken", message: "x" } });
      }
      users[body.username] = body.password;
      return reply(201, { id: "u1", username: body.username });
    }
    if (path === "/auth/logout") return route.fulfill({ status: 204, headers: CORS });
    if (path === "/auth/refresh") {
      return reply(401, { error: { code: "unauthorized", message: "x" } });
    }
    if (path === "/sync/pull") return reply(200, { items: [], next_cursor: 0, has_more: false });
    return reply(200, { id: "11111111-1111-4111-8111-111111111111", version: 1 });
  });
  return requests;
}

async function openAccount(page) {
  await page.locator("details.service-menu > summary").click();
  await page.locator("[data-account-open]").click();
  await expect(page.locator("[data-account-dialog]")).toBeVisible();
}

async function submit(page, username, password) {
  await page.locator('[data-account-field="username"]').fill(username);
  await page.locator('[data-account-field="password"]').fill(password);
  await page.locator("[data-account-submit]").click();
}

test("W2B: sign in starts the sync, tokens stay out of storage and URLs, sign out clears the session", async ({ page }) => {
  const sink = createSink();
  await openHero(page, "aurelia", sink);
  const requests = await mockApi(page, { daniel: PASSWORD });
  await expect(page.locator("[data-account-open]")).toHaveText("Войти");
  await openAccount(page);
  await submit(page, "daniel", PASSWORD);
  await expect(page.locator("[data-account-dialog]")).toHaveCount(0);
  await expect(page.locator("[data-account-open]")).toHaveText("Аккаунт: daniel");
  await expect
    .poll(() => requests.some((item) => item.method === "POST" && item.path === "/characters"), {
      timeout: 10000
    })
    .toBe(true);
  const upload = requests.find((item) => item.path === "/characters");
  expect(upload.authorization).toBe("Bearer tok-daniel");
  expect(requests.every((item) => !item.search.includes("tok-daniel"))).toBe(true);
  const stored = await page.evaluate(() =>
    JSON.stringify({ ...globalThis.localStorage, ...globalThis.sessionStorage })
  );
  expect(stored.includes("tok-daniel")).toBe(false);
  expect(stored.includes("secret-pass")).toBe(false);
  expect(page.url().includes("tok-daniel")).toBe(false);
  await openAccount(page);
  await expect(page.locator("[data-account-user]")).toContainText("daniel");
  await page.locator("[data-account-logout]").click();
  await expect(page.locator("[data-account-dialog]")).toHaveCount(0);
  await expect(page.locator("[data-account-open]")).toHaveText("Войти");
  expect(requests.at(-1).path).toBe("/auth/logout");
  expectCleanSink(sink);
});

test("W2B: a wrong password and a taken username show messages and keep the username", async ({ page }) => {
  const sink = createSink();
  await openHero(page, "aurelia", sink);
  await mockApi(page, { daniel: PASSWORD });
  await openAccount(page);
  await submit(page, "daniel", "wrong-password");
  await expect(page.locator("[data-account-error]")).toHaveText("Неверный логин или пароль.");
  await expect(page.locator('[data-account-field="username"]')).toHaveValue("daniel");
  await expect(page.locator('[data-account-field="password"]')).toHaveValue("");
  await page.locator("[data-account-toggle]").click();
  await submit(page, "daniel", "another-pass-123");
  await expect(page.locator("[data-account-error]")).toHaveText("Такой логин уже занят.");
  await submit(page, "ab", "x");
  await expect(page.locator("[data-account-error]")).toContainText("3-32 символа");
  expect(sink.pageErrors).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-account-dialog]")).toHaveCount(0);
});

test("W2B: signing in as another user asks for confirmation first", async ({ page }) => {
  const sink = createSink();
  await openHero(page, "aurelia", sink);
  const requests = await mockApi(page, { daniel: PASSWORD, other: "other-pass-123" });
  await openAccount(page);
  await submit(page, "daniel", PASSWORD);
  await expect(page.locator("[data-account-open]")).toHaveText("Аккаунт: daniel");
  await openAccount(page);
  await page.locator("[data-account-logout]").click();
  await expect(page.locator("[data-account-open]")).toHaveText("Войти");
  await openAccount(page);
  const loginsBefore = requests.filter((item) => item.path === "/auth/login").length;
  await submit(page, "other", "other-pass-123");
  const message = page.locator("[data-confirm-sheet-message]");
  await expect(message).toContainText("«daniel»");
  await expect(message).toContainText("«other»");
  await page.locator("[data-confirm-sheet-cancel]").click();
  await expect(page.locator("[data-account-error]")).toHaveText("Вход отменён.");
  expect(requests.filter((item) => item.path === "/auth/login").length).toBe(loginsBefore);
  await submit(page, "other", "other-pass-123");
  await page.locator("[data-confirm-sheet-confirm]").click();
  await expect(page.locator("[data-account-dialog]")).toHaveCount(0);
  await expect(page.locator("[data-account-open]")).toHaveText("Аккаунт: other");
  expect(sink.pageErrors).toEqual([]);
});
