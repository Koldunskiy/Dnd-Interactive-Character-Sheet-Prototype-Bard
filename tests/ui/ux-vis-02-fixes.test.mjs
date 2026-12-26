import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseRuleBlocks } from "../helpers/css-blocks.mjs";
import {
  SCROLL_TOP_THRESHOLD,
  bindScrollTop,
  computeFooterLift,
  isScrollTopVisible,
} from "../../scripts/ui/scroll-top.js";

const PFX6 = "body.sara-ux.sara-ux.sara-ux.sara-ux.sara-ux.sara-ux.sx-v11.sx-v12";
const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const codex = stripComments(fs.readFileSync("styles/sara-ux-codex.css", "utf8"));
const responsive = stripComments(fs.readFileSync("styles/sara-ux-responsive.css", "utf8"));
const html = fs.readFileSync("index.html", "utf8");
const app = fs.readFileSync("scripts/app.js", "utf8");
const head = fs.readFileSync("scripts/render/sara-head.js", "utf8");

function declarations(body) {
  const map = new Map();
  for (const part of body.split(";")) {
    const index = part.indexOf(":");
    if (index < 0) continue;
    map.set(part.slice(0, index).trim(), part.slice(index + 1).trim().replace(/\s+/g, " "));
  }
  return map;
}

function ruleFor(css, selector) {
  const merged = new Map();
  for (const { prelude, body } of parseRuleBlocks(css)) {
    if (prelude.startsWith("@")) continue;
    if (prelude.split(",").map((entry) => entry.trim()).includes(selector)) {
      for (const [name, value] of declarations(body)) merged.set(name, value);
    }
  }
  assert.ok(merged.size > 0, `rule for "${selector}" is missing`);
  return merged;
}

test("UX-VIS-02: the header is sticky and its dropdowns are not clipped", () => {
  const topbar = ruleFor(codex, `${PFX6} .topbar.card`);
  assert.equal(topbar.get("position"), "sticky");
  assert.equal(topbar.get("top"), "0");
  assert.equal(topbar.get("z-index"), "60");
  assert.equal(topbar.has("overflow"), false);
  assert.equal(topbar.has("isolation"), false);
  assert.doesNotMatch(codex, /\.topbar[^{}]*\{[^}]*overflow\s*:\s*hidden/);
});

test("UX-VIS-02: sticky blocks count from the live header height, not from zero", () => {
  assert.doesNotMatch(codex, /--sx-head-h/);
});

test("UX-VIS-02: profile abilities block is a normal grid item on desktop", () => {
  const desktop = parseRuleBlocks(responsive).find((block) => block.prelude === "@media (min-width: 1100px) and (min-height: 501px)");
  assert.ok(desktop);
  const selector = 'body.sara-ux.sara-ux.sara-ux.sx-v11.sx-v12 #profilePanel .main > [data-sara-key="profile-abilities"]';
  const abilities = ruleFor(desktop.body, selector);
  assert.equal(abilities.get("grid-column"), "1");
  assert.equal(abilities.get("grid-row"), "5 / span 2");
  assert.equal(abilities.has("position"), false);
  assert.equal(abilities.has("top"), false);
});

test("UX-VIS-02: compact header only applies while the header is sticky", () => {
  assert.match(head, /const position = window\.getComputedStyle\(topbar\)\.position;/);
  assert.match(head, /position !== "sticky" && position !== "fixed"/);
  assert.match(head, /topbar\.removeAttribute\("data-compact"\)/);
});

test("UX-VIS-02: scroll-top helpers", () => {
  assert.equal(SCROLL_TOP_THRESHOLD, 400);
  assert.equal(isScrollTopVisible(399), false);
  assert.equal(isScrollTopVisible(400), true);
  assert.equal(isScrollTopVisible(undefined), false);
  assert.equal(isScrollTopVisible("abc"), false);
  assert.equal(computeFooterLift("60px", 69), 129);
  assert.equal(computeFooterLift("0px", 69), 69);
  assert.equal(computeFooterLift("auto", 69), 69);
  assert.equal(computeFooterLift("60px", 0), 0);
  assert.equal(computeFooterLift("60px", NaN), 0);
});

function makeEnv({ scrollY = 0, innerHeight = 844, footer: footerSpec = null, reduce = false } = {}) {
  const calls = { scrollTo: [], winListeners: [], docListeners: [], buttonListeners: [], frames: 0 };
  const props = new Map();
  const button = {
    dataset: {},
    style: { setProperty: (name, value) => props.set(name, value) },
    addEventListener: (type, handler) => calls.buttonListeners.push([type, handler]),
  };
  const footer = footerSpec === null ? null : {
    getClientRects: () => [{}],
    offsetHeight: footerSpec.height,
  };
  const doc = {
    querySelector: (selector) => {
      if (selector === "[data-scroll-top]") return button;
      if (selector === ".combat-primary-footer") return footer;
      return null;
    },
    addEventListener: (type, handler, capture) => calls.docListeners.push([type, handler, capture]),
  };
  const win = {
    scrollY,
    innerHeight,
    addEventListener: (type, handler) => calls.winListeners.push([type, handler]),
    requestAnimationFrame: (callback) => { calls.frames += 1; callback(); return calls.frames; },
    scrollTo: (options) => calls.scrollTo.push(options),
    matchMedia: () => ({ matches: reduce }),
    getComputedStyle: () => ({ bottom: footerSpec?.bottom ?? "auto" }),
  };
  return { doc, win, button, props, calls };
}

test("UX-VIS-02: bindScrollTop shows the button after the threshold and is idempotent", () => {
  const env = makeEnv({ scrollY: 120 });
  assert.equal(bindScrollTop(env.doc, env.win), true);
  assert.equal(env.button.dataset.visible, "false");
  assert.equal(env.props.get("--scroll-top-lift"), "0px");
  env.win.scrollY = 900;
  env.calls.winListeners.find(([type]) => type === "scroll")[1]();
  assert.equal(env.button.dataset.visible, "true");
  assert.equal(bindScrollTop(env.doc, env.win), true);
  assert.equal(env.calls.winListeners.filter(([type]) => type === "scroll").length, 1);
  assert.equal(env.calls.buttonListeners.length, 1);
  assert.deepEqual(env.calls.docListeners.map(([type, , capture]) => [type, capture]), [["click", true]]);
  assert.equal(bindScrollTop(null, env.win), false);
  assert.equal(bindScrollTop({ querySelector: () => null }, env.win), false);
});

test("UX-VIS-02: bindScrollTop lifts the button above the combat footer and scrolls to the top", () => {
  const env = makeEnv({ scrollY: 900, innerHeight: 844, footer: { bottom: "60px", height: 69 } });
  bindScrollTop(env.doc, env.win);
  assert.equal(env.props.get("--scroll-top-lift"), "129px");
  env.calls.buttonListeners[0][1]();
  assert.deepEqual(env.calls.scrollTo, [{ top: 0, behavior: "smooth" }]);

  const reduced = makeEnv({ scrollY: 900, reduce: true });
  bindScrollTop(reduced.doc, reduced.win);
  reduced.calls.buttonListeners[0][1]();
  assert.deepEqual(reduced.calls.scrollTo, [{ top: 0, behavior: "auto" }]);
});

test("UX-VIS-02: scroll-top markup, wiring and styles", () => {
  assert.equal((html.match(/data-scroll-top/g) ?? []).length, 1);
  assert.match(html, /<button type="button" class="scroll-top" data-scroll-top aria-label="Наверх" data-visible="false">/);
  assert.ok(html.indexOf("data-scroll-top") < html.indexOf('<dialog id="actionWorkspaceRoot"'));
  assert.match(app, /import \{ bindScrollTop \} from "\.\/ui\/scroll-top\.js";/);
  assert.match(app, /bindScrollTop\(\);\s*bindAppControls\(\);\s*bindHeaderMenus\(\);\s*const preferences = readAppPreferences\(\);/);
  const button = ruleFor(codex, `${PFX6} .scroll-top`);
  assert.equal(button.get("position"), "fixed");
  assert.equal(button.get("width"), "44px");
  assert.equal(button.get("height"), "44px");
  assert.match(button.get("bottom"), /^max\(calc\(var\(--scroll-top-base\) \+ env\(safe-area-inset-bottom\)\), calc\(var\(--scroll-top-lift, 0px\) \+ 12px\)\)$/);
  assert.equal(button.get("visibility"), "hidden");
  assert.equal(ruleFor(codex, `${PFX6} .scroll-top[data-visible="true"]`).get("visibility"), "visible");
  assert.match(codex, /@media \(prefers-reduced-motion: reduce\)/);
});
