import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseRuleBlocks } from "../helpers/css-blocks.mjs";

const PFX = "body.sara-ux.sara-ux.sara-ux.sx-v11.sx-v12";
const read = (path) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const v12 = () => parseRuleBlocks(strip(read("styles/sara-ux-v12.css")));

test("HDR-01: the masthead is fixed and its page-flow footprint is reserved by the layout", () => {
  const blocks = v12();
  const fixed = blocks.find(({ prelude }) => prelude === `${PFX} .page > .topbar.topbar.topbar.card`);
  assert.ok(fixed, "fixed masthead rule");
  assert.match(fixed.body, /position:\s*fixed;/);
  assert.match(fixed.body, /top:\s*0;/);
  assert.match(fixed.body, /left:\s*0;/);
  assert.match(fixed.body, /right:\s*0;/);
  const layout = blocks.find(({ prelude }) => prelude === `${PFX} .page > .app-layout`);
  assert.ok(layout, "layout footprint rule");
  assert.match(layout.body, /margin-top:\s*var\(--sx-head-full,\s*198px\);/);
});

test("HDR-01: the head script reserves the expanded height and does not measure while compact or settling", () => {
  const head = read("scripts/render/sara-head.js");
  assert.match(head, /function syncHeadFootprint\(topbar\) \{/);
  assert.match(head, /if \(headSettling \|\| topbar\.hasAttribute\("data-compact"\)\) return;/);
  assert.match(head, /setProperty\("--sx-head-full"/);
  assert.match(head, /const HEAD_SETTLE_MS = 400;/);
  assert.match(head, /syncHeadHeight\(topbar\);\s*syncHeadFootprint\(topbar\);/);
});
