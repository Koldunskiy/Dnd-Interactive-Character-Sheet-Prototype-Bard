import { expect } from "@playwright/test";

export const HEROES = ["aurelia", "sara-velaris", "edvin-kholt"];
export const VIEWPORTS = [
  { name: "390", width: 390, height: 844 },
  { name: "768", width: 768, height: 1024 },
  { name: "1440", width: 1440, height: 900 }
];

const LOCAL = /^(http:\/\/127\.0\.0\.1:4173\/|data:|blob:)/;

export function createSink() {
  return { external: [], pageErrors: [], consoleErrors: [], warnings: [], badResponses: [], fonts: [] };
}

export async function attachSink(page, sink) {
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (LOCAL.test(url)) return route.continue();
    sink.external.push(url);
    return route.abort();
  });
  page.on("pageerror", (error) => sink.pageErrors.push(String(error)));
  page.on("console", (message) => {
    if (message.type() === "error") sink.consoleErrors.push(message.text());
    if (message.type() === "warning") sink.warnings.push(message.text());
  });
  page.on("response", (response) => {
    if (response.status() >= 400) sink.badResponses.push(`${response.status()} ${response.url()}`);
  });
  page.on("requestfinished", (request) => {
    if (/\.(woff2?|ttf)$/.test(request.url())) sink.fonts.push(request.url().split("/").pop());
  });
}

export async function openHero(page, heroId, sink) {
  await attachSink(page, sink);
  await page.goto("/index.html");
  const pick = page.locator(`.character-picker__button[data-hero="${heroId}"]`);
  await expect(pick).toBeVisible();
  await pick.click();
  const bar = page.locator("header.topbar");
  await expect(bar).toBeVisible();
  return bar;
}

export function expectCleanSink(sink) {
  expect(sink.pageErrors, "page errors").toEqual([]);
  expect(sink.consoleErrors, "console errors").toEqual([]);
  expect(sink.external, "external requests").toEqual([]);
  expect(sink.badResponses, "responses with status >= 400").toEqual([]);
}
