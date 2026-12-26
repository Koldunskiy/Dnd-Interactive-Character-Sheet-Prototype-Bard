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

test("HDR-02: the service menu sits at the same level as the rest menu and is opaque", () => {
  const rule = v12().find(({ prelude }) => prelude === `${HEAD} .service-menu[open] .service-menu__content`);
  assert.ok(rule, "service menu rule");
  assert.match(rule.body, /z-index:\s*70;/);
  assert.match(rule.body, /background:\s*var\(--sx-card\);/);
});

test("HDR-02: the rest and service buttons have their own surface and keep the open accent", () => {
  const blocks = v12();
  const surface = blocks.find(({ prelude }) => prelude === `${HEAD} .rest-menu__summary, ${HEAD} .service-menu__summary`);
  assert.ok(surface, "button surface rule");
  assert.match(surface.body, /border:\s*1px solid var\(--sx-line\);/);
  assert.match(surface.body, /border-radius:\s*var\(--sx-radius-md\);/);
  assert.match(surface.body, /background:\s*color-mix\(in srgb, var\(--sx-bg\) 80%, transparent\);/);
  assert.match(surface.body, /color:\s*var\(--sx-text\);/);
  const open = blocks.find(({ prelude }) => prelude === `${HEAD} .rest-menu[open] .rest-menu__summary, ${HEAD} .service-menu[open] .service-menu__summary`);
  assert.ok(open, "open state rule");
  assert.match(open.body, /border-color:\s*var\(--sx-accent\);/);
  assert.match(open.body, /color:\s*var\(--sx-accent\);/);
});
