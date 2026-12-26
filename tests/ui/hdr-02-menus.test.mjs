import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseRuleBlocks } from "../helpers/css-blocks.mjs";

const PFX = "body.sara-ux.sara-ux.sara-ux.sx-v11.sx-v12";
const HEAD = `${PFX} .page > .topbar.topbar.topbar`;
const read = (path) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const norm = (text) => text.replace(/\s+/g, " ").trim();
const v12 = () => parseRuleBlocks(strip(read("styles/sara-ux-v12.css"))).map(({ prelude, body }) => ({ prelude: norm(prelude), body }));

test("HDR-02: both header menus sit at the same level and have an opaque background", () => {
  const rule = v12().find(({ prelude }) => prelude === `${HEAD} .service-menu[open] .service-menu__content, ${HEAD} .rest-menu[open] .rest-menu__content`);
  assert.ok(rule, "menus rule");
  assert.match(rule.body, /z-index:\s*70;/);
  assert.match(rule.body, /background-color:\s*var\(--sx-bg\);/);
  assert.match(rule.body, /background-image:\s*linear-gradient\(var\(--sx-card\), var\(--sx-card\)\);/);
});

test("HDR-02: the rest and service buttons have their own surface and keep the open accent", () => {
  const blocks = v12();
  const surface = blocks.find(({ prelude }) => prelude === `${HEAD} .rest-menu__summary, ${HEAD} .service-menu__summary`);
  assert.ok(surface, "button surface rule");
  assert.match(surface.body, /border:\s*1px solid var\(--sx-line\);/);
  assert.match(surface.body, /border-radius:\s*var\(--sx-radius-md\);/);
  assert.match(surface.body, /background:\s*color-mix\(in srgb, var\(--sx-bg\) (80|90)%, transparent\);/);
  assert.match(surface.body, /color:\s*var\(--sx-text\);/);
  const open = blocks.find(({ prelude }) => prelude === `${HEAD} .rest-menu[open] .rest-menu__summary, ${HEAD} .service-menu[open] .service-menu__summary`);
  assert.ok(open, "open state rule");
  assert.match(open.body, /border-color:\s*var\(--sx-accent\);/);
  assert.match(open.body, /color:\s*var\(--sx-accent\);/);
});

test("HDR-02: hidden tags in the compact masthead do not widen the grid columns", () => {
  const rule = v12().find(({ prelude }) => prelude === `${HEAD}[data-compact] .sara-head__tags`);
  assert.ok(rule, "compact tags rule");
  assert.match(rule.body, /(contain:\s*inline-size;|grid-column:\s*1\s*\/\s*-1;)/);
});

test("HDR-02: on desktop the chapter title starts at the name column", () => {
  const media = v12().find(({ prelude }) => prelude === "@media (min-width: 1100px) and (min-height: 501px)");
  assert.ok(media, "desktop media block");
  const inner = parseRuleBlocks(media.body).map(({ prelude, body }) => ({ prelude: norm(prelude), body }));
  const title = inner.find(({ prelude }) => prelude === `${HEAD} .mast-title`);
  assert.ok(title, "title rule");
  assert.match(title.body, /grid-column:\s*2\s*\/\s*-1;/);
});
