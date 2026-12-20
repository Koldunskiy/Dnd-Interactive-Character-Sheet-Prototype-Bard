import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseRuleBlocks } from "../helpers/css-blocks.mjs";
import { bindHeaderMenus, isRestAction, resolveRestInvoker } from "../../scripts/ui/header-menus.js";

const PFX = "body.sara-ux.sara-ux.sara-ux.sx-v11.sx-v12";
const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const html = fs.readFileSync("index.html", "utf8");
const css = stripComments(fs.readFileSync("styles/sara-ux-rest.css", "utf8"));
const appSource = fs.readFileSync("scripts/app.js", "utf8");

function declarations(body) {
  const map = new Map();
  for (const part of body.split(";")) {
    const index = part.indexOf(":");
    if (index < 0) continue;
    map.set(part.slice(0, index).trim(), part.slice(index + 1).trim().replace(/\s+/g, " "));
  }
  return map;
}

function ruleFor(selector) {
  const merged = new Map();
  for (const { prelude, body } of parseRuleBlocks(css)) {
    if (prelude.split(",").map((entry) => entry.trim()).includes(`${PFX} ${selector}`)) {
      for (const [name, value] of declarations(body)) merged.set(name, value);
    }
  }
  assert.ok(merged.size > 0, `rule for "${selector}" is missing`);
  return merged;
}

test("UX-REST-01: rest menu sits before the service menu and owns both rest buttons", () => {
  assert.equal((html.match(/<details class="rest-menu">/g) ?? []).length, 1);
  assert.equal((html.match(/class="service-menu"/g) ?? []).length, 1);
  const restStart = html.indexOf('<details class="rest-menu">');
  const restEnd = html.indexOf("</details>", restStart);
  const serviceStart = html.indexOf('<details class="service-menu">');
  const serviceEnd = html.indexOf("</details>", serviceStart);
  assert.ok(restStart > 0 && restEnd > restStart && serviceStart > restEnd);
  const restMarkup = html.slice(restStart, restEnd);
  const serviceMarkup = html.slice(serviceStart, serviceEnd);
  assert.match(restMarkup, /<summary class="btn rest-menu__summary" aria-label="Отдых">/);
  assert.match(restMarkup, /<svg class="i i--md"[^>]*aria-hidden="true"[^>]*><path d="M20 14\.5A8 8 0 1 1 9\.5 4a6\.5 6\.5 0 0 0 10\.5 10\.5z"\/><\/svg>/);
  assert.match(restMarkup, /data-action="short-rest">Короткий отдых</);
  assert.match(restMarkup, /data-action="long-rest">Долгий отдых</);
  assert.equal((html.match(/data-action="short-rest"/g) ?? []).length, 1);
  assert.equal((html.match(/data-action="long-rest"/g) ?? []).length, 1);
  assert.doesNotMatch(serviceMarkup, /short-rest|long-rest/);
  assert.match(serviceMarkup, /data-app-action="choose-characters"/);
  assert.match(serviceMarkup, /data-action="reset-runtime"/);
});

test("UX-REST-01: stylesheet order keeps responsive layer last", () => {
  const links = [...html.matchAll(/<link rel="stylesheet" href="\.\/styles\/([^"]+)">/g)].map((match) => match[1]);
  assert.equal(links.at(-1), "sara-ux-responsive.css");
  assert.equal(links.at(-2), "sara-ux-rest.css");
  assert.equal(links.at(-3), "sara-ux-v12.css");
  assert.equal(links.filter((name) => name === "sara-ux-rest.css").length, 1);
});

test("UX-REST-01: rest menu stylesheet is prefixed, token-based and sizes the button for touch", () => {
  const blocks = parseRuleBlocks(css);
  assert.ok(blocks.length >= 8);
  for (const { prelude } of blocks) {
    for (const selector of prelude.split(",").map((entry) => entry.trim())) {
      assert.ok(selector === PFX || selector.startsWith(`${PFX} `), selector);
    }
  }
  assert.doesNotMatch(css, /!important/);
  assert.doesNotMatch(css, /:\s*[^;{}]*#[0-9a-fA-F]{3,8}\b/);
  assert.equal(ruleFor(".topbar").get("grid-template-columns"), "auto minmax(0, 1fr) auto auto");
  const restSlot = ruleFor(".topbar .rest-menu");
  assert.equal(restSlot.get("grid-column"), "3");
  assert.equal(restSlot.get("grid-row"), "1");
  assert.equal(ruleFor(".topbar .service-menu").get("grid-column"), "4");
  const summary = ruleFor(".page .rest-menu__summary");
  for (const name of ["width", "height", "min-width", "min-height"]) assert.equal(summary.get(name), "44px", name);
  assert.equal(summary.get("border-radius"), "50%");
  const panel = ruleFor(".page .rest-menu__content");
  assert.equal(panel.get("position"), "absolute");
  assert.equal(panel.get("right"), "0");
  assert.match(panel.get("width"), /100vw - 24px/);
  assert.equal(ruleFor(".page .rest-menu__content .btn").get("min-height"), "44px");
});

test("UX-REST-01: resolveRestInvoker closes the menu and hands focus to the summary", () => {
  const calls = [];
  const summary = { focus: (options) => calls.push(["focus", options]) };
  const menu = {
    querySelector: (selector) => (selector === "summary" ? summary : null),
    removeAttribute: (name) => calls.push(["remove", name]),
  };
  const button = { closest: (selector) => (selector === ".rest-menu" ? menu : null) };
  assert.equal(resolveRestInvoker(button), summary);
  assert.deepEqual(calls, [["remove", "open"], ["focus", { preventScroll: true }]]);

  const outside = { closest: () => null };
  assert.equal(resolveRestInvoker(outside), outside);
  assert.equal(resolveRestInvoker(null), null);
  const noSummary = {
    closest: () => ({ querySelector: () => null, removeAttribute: () => {} }),
  };
  assert.equal(resolveRestInvoker(noSummary), noSummary);
  assert.equal(isRestAction("short-rest"), true);
  assert.equal(isRestAction("long-rest"), true);
  assert.equal(isRestAction("reset-runtime"), false);
});

test("UX-REST-01: opening one header menu closes the other and binding is idempotent", () => {
  const makeMenu = () => {
    const listeners = [];
    return { open: false, listeners, addEventListener: (type, handler) => listeners.push([type, handler]) };
  };
  const rest = makeMenu();
  const service = makeMenu();
  const doc = { querySelectorAll: () => [rest, service] };
  assert.equal(bindHeaderMenus(doc), 2);
  assert.equal(bindHeaderMenus(doc), 2);
  assert.equal(rest.listeners.length, 1);
  assert.equal(service.listeners.length, 1);
  assert.equal(rest.listeners[0][0], "toggle");

  rest.open = true;
  service.open = true;
  rest.listeners[0][1]();
  assert.equal(rest.open, true);
  assert.equal(service.open, false);

  rest.open = false;
  service.open = true;
  rest.listeners[0][1]();
  assert.equal(service.open, true);
  assert.equal(bindHeaderMenus({ querySelectorAll: () => [] }), 0);
  assert.equal(bindHeaderMenus(null), 0);
});

test("UX-REST-01: app wiring uses the rest invoker for the monk workspace and binds header menus", () => {
  assert.match(appSource, /import \{ bindHeaderMenus, isRestAction, resolveRestInvoker \} from "\.\/ui\/header-menus\.js";/);
  assert.match(appSource, /const restInvoker = isRestAction\(action\) \? resolveRestInvoker\(target\) : target;/);
  assert.match(appSource, /openSaraBattleCommand\("completed-rest", restInvoker, \{/);
  assert.match(appSource, /bindAppControls\(\);\s*bindHeaderMenus\(\);\s*const preferences = readAppPreferences\(\);/);
});
