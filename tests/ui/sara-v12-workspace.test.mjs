import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync("styles/sara-ux-v12.css", "utf8");
const exactBody = "body.sara-ux.sara-ux.sara-ux.sx-v11.sx-v12";

test("UX-R5-FIX-04e workspace source guard: compact safe-width action and incoming styling", () => {
  assert.match(css, new RegExp(`${exactBody.replaceAll(".", "\\.")} \\.combat-workspace-host \\.action-workspace__header\\s*\\{[^}]*min-height:\\s*64px`));
  assert.match(css, new RegExp(`${exactBody.replaceAll(".", "\\.")} \\.combat-workspace-host \\.action-workspace__footer\\s*\\{[^}]*env\\(safe-area-inset-bottom\\)`));
  assert.match(css, /\.combat-workspace-host \.workspace-nav button\s*\{[^}]*min-height:\s*44px/);
  assert.match(css, /\.combat-workspace-host \.workspace-hint\s*\{[^}]*min-height:\s*44px/);
  assert.match(css, /\.combat-workspace-host \.workspace-error\s*\{[^}]*min-height:\s*44px/);
  assert.match(css, /\.combat-workspace-host \.choice-group__face\s*\{[^}]*min-height:\s*52px/);
  assert.match(css, /\.combat-workspace-host \.die-picker__grid\s*\{[^}]*grid-template-columns:\s*repeat\(var\(--die-picker-columns,\s*5\),\s*minmax\(0,\s*1fr\)\)/);
  assert.match(css, /\.combat-workspace-host \.die-picker__face\s*\{[^}]*min-height:\s*52px/);
  assert.match(css, /\.combat-workspace-host \.incoming-source-categories\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  assert.match(css, /\.combat-workspace-host \.incoming-source-category button,\s*[\s\S]*?\.combat-workspace-host \.incoming-verdict\s*\{[^}]*min-height:\s*44px/);
  assert.match(css, /\.battle-end-turn-confirm\s*\{[^}]*border-radius:\s*var\(--sx-radius-lg\)/);
  assert.match(css, /\.battle-end-turn-confirm__actions button\s*\{[^}]*min-height:\s*52px/);
  assert.match(css, /@media \(max-width:\s*360px\)[\s\S]*\.combat-workspace-host \.die-picker__grid[\s\S]*grid-template-columns:\s*repeat\(var\(--die-picker-columns,\s*5\),\s*minmax\(44px,\s*1fr\)\)/);
});
