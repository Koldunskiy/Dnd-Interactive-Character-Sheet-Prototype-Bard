import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseRuleBlocks } from "../helpers/css-blocks.mjs";

const PFX = "body.sara-ux.sara-ux.sara-ux.sx-v11.sx-v12";
const read = (path) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

test("HDR-01: header tabs have their own readable surface", () => {
  const blocks = parseRuleBlocks(strip(read("styles/sara-ux-responsive.css")));
  const wide = blocks.find(({ prelude }) => prelude === "@media (min-width: 700px) and (min-height: 501px)");
  assert.ok(wide, "wide block");
  const inner = parseRuleBlocks(wide.body);
  const nav = inner.find(({ prelude }) => prelude === `${PFX} .topbar > nav.tabs`);
  assert.ok(nav, "nav rule");
  assert.match(nav.body, /gap:\s*4px;/);
  const tab = inner.find(({ prelude }) => prelude === `${PFX} .topbar > nav.tabs .tab-btn`);
  assert.ok(tab, "tab rule");
  assert.match(tab.body, /border:\s*1px solid var\(--sx-line\);/);
  assert.match(tab.body, /border-radius:\s*var\(--sx-radius-md\);/);
  assert.match(tab.body, /background:\s*color-mix\(in srgb, var\(--sx-bg\) 80%, transparent\);/);
  assert.match(tab.body, /color:\s*var\(--sx-text\);/);
  const active = inner.find(({ prelude }) => prelude === `${PFX} .topbar > nav.tabs .tab-btn.is-active`);
  assert.ok(active, "active tab rule");
  assert.match(active.body, /border-color:\s*var\(--sx-accent\);/);
  assert.match(active.body, /background:\s*color-mix\(in srgb, var\(--sx-bg\) 92%, transparent\);/);
  assert.match(active.body, /box-shadow:\s*inset 0 -3px 0 var\(--sx-accent\);/);
});

test("HDR-01: the chapter title has its own readable surface", () => {
  const blocks = parseRuleBlocks(strip(read("styles/sara-ux-v12.css")));
  const title = blocks.find(({ prelude, body }) => prelude === `${PFX} .topbar .mast-title` && /text-shadow:/.test(body));
  assert.ok(title, "title surface rule");
  assert.match(title.body, /padding-right:\s*12px;/);
  assert.match(title.body, /border-radius:\s*var\(--sx-radius-md\);/);
  assert.match(title.body, /color:\s*var\(--text-strong\);/);
  assert.match(title.body, /background:\s*linear-gradient\(90deg, transparent 0%, color-mix\(in srgb, var\(--sx-bg\) 78%, transparent\) 55%\);/);
  assert.match(title.body, /text-shadow:\s*0 1px 3px color-mix\(in srgb, black 80%, transparent\);/);
});
