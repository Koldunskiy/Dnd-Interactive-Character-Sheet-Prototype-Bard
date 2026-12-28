import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseRuleBlocks } from "../helpers/css-blocks.mjs";

const cssPath = "styles/sara-ux-v12.css";
const css = fs.readFileSync(cssPath, "utf8");


test("source guard: HUD quick-action gold and labels keep separate rule blocks", () => {
  const blocks = parseRuleBlocks(css);
  const gold = blocks.filter(({ prelude }) =>
    prelude.includes(".sara-hud__resource .qbtn.heal.gold"));
  const labels = blocks.filter(({ prelude }) =>
    prelude.includes(".sara-hud__resource .qbtn span"));
  assert.equal(gold.length, 1);
  assert.match(gold[0].body, /background:\s*var\(--sx-accent\)/);
  assert.match(gold[0].body, /background:\s*color-mix/);
  assert.equal(labels.length, 1);
  assert.doesNotMatch(labels[0].body, /background\s*:/);
});

test("source guard: disclosed profile blocks keep 12px horizontal padding", () => {
  const blocks = parseRuleBlocks(css);
  const disclosure = blocks.filter(({ prelude }) =>
    prelude.includes(".fold > :not(summary)") &&
    prelude.includes(".feature-card > :not(summary)") &&
    prelude.includes(".race-card > :not(summary)") &&
    prelude.includes(".background-card > :not(summary)"));
  assert.equal(disclosure.length, 1);
  assert.match(disclosure[0].body, /padding:\s*0 12px 12px/);
  assert.doesNotMatch(disclosure[0].body, /padding-left:\s*0|padding-right:\s*0/);
});
