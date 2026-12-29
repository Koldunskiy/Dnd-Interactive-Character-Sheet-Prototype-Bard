import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (file) => readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const head = read("scripts/render/sara-head.js");
const css = read("styles/sara-ux-v12.css");

test("UI-FIX-HUD-01: the body flag is toggled with the header state and cleared on the legacy branches", () => {
  assert.match(head, /if \(next === compact\) return;\s*document\.body\.toggleAttribute\("data-head-compact", next\);\s*compact = next;\s*topbar\.toggleAttribute\("data-compact", compact\);\s*headSettling = true;/);
  assert.match(head, /topbar\.removeAttribute\("data-compact"\);\s*document\.body\.removeAttribute\("data-head-compact"\);/);
  assert.match(head, /document\.documentElement\.style\.removeProperty\("--sx-head-compact"\);/);
});

test("UI-FIX-HUD-01: the compact height is measured ahead of time with the footprint, not while scrolling", () => {
  assert.match(head, /function measureCompactHeight\(topbar\) \{/);
  assert.match(head, /const compactHeight = key === compactProbeKey \? 0 : measureCompactHeight\(topbar\);/);
  assert.match(head, /root\.style\.setProperty\("--sx-head-compact", `\$\{compactHeight\}px`\);/);
  assert.doesNotMatch(head, /syncCompactHeight/);
});

test("UI-FIX-HUD-01: the compact height follows the live header while compact", () => {
  assert.match(head, /function syncHeadHeight\(topbar\) \{\s*document\.documentElement\.style\.setProperty\("--sx-head-h", `\$\{topbar\.offsetHeight\}px`\);\s*if \(topbar\.hasAttribute\("data-compact"\)\) \{\s*document\.documentElement\.style\.setProperty\("--sx-head-compact", `\$\{topbar\.offsetHeight\}px`\);\s*\}\s*\}/);
});

test("UI-FIX-HUD-01: --sx-head-h keeps a single writer and the settle guards stay", () => {
  assert.equal((head.match(/style\.setProperty\("--sx-head-h"/g) ?? []).length, 1);
  assert.match(head, /const HEAD_SETTLE_MS = 400;/);
  assert.match(head, /if \(headSettling\) return;/);
});

test("UI-FIX-HUD-01: sticky blocks switch to the compact height through a cheap body attribute rule", () => {
  const rule = css.match(/\n(body\.sara-ux\.sara-ux\.sara-ux\.sx-v11\.sx-v12\[data-head-compact\] :is\(\[data-sara-hud\], \.hud\)) \{([^}]*)\}/);
  assert.ok(rule, "compact sticky rule exists");
  assert.match(rule[2], /top:\s*var\(--sx-head-compact,\s*var\(--sx-head-h,\s*0px\)\);/);
  assert.doesNotMatch(css, /data-head-compact[^{]*:has\(/);
});
