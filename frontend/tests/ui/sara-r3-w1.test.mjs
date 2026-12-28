import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("static Aurelia markup stays hidden until app.js selects a screen", () => {
  const css = readFileSync("styles/characters.css", "utf8");
  assert.match(css, /\.page:not\(\[data-screen\]\) > \.app-layout/);
  assert.match(css, /visibility:\s*hidden/);
  assert.match(css, /@keyframes page-boot-reveal/);
});

test("profile legend keeps a gap between its two items", () => {
  const css = readFileSync("styles/sara-ux-v11-profile.css", "utf8");
  assert.match(css, /\.legend\s*\{[^}]*display:\s*flex[^}]*gap:\s*4px 16px/s);
});

test("confirm sheet is stacked above the bottom tabs and the task dock", () => {
  const workspace = readFileSync("styles/sara-ux-workspace.css", "utf8");
  const sheetZ = [...workspace.matchAll(/\.confirm-sheet\s*\{[^}]*z-index:\s*(\d+)/g)]
    .map((match) => Number(match[1])).at(-1);
  assert.ok(sheetZ > 100, `confirm sheet z-index ${sheetZ} must exceed tabs and task dock (100)`);
});

test("action cards keep icon and text in separate grid columns", () => {
  const css = readFileSync("styles/sara-ux-v11-combat.css", "utf8");
  assert.match(css, /\.battle-home-action \{ grid-template-columns: 38px minmax\(0, 1fr\) auto; \}/);
  assert.match(css, /\.battle-command-row > em \{ max-width: 120px;/);
});

test("workspace footer stacks its action groups instead of squeezing them in one row", () => {
  const css = readFileSync("styles/sara-ux-workspace.css", "utf8");
  assert.match(css, /\[data-workspace-footer\] \{ display: grid; grid-template-columns: minmax\(0, 1fr\);/);
});
