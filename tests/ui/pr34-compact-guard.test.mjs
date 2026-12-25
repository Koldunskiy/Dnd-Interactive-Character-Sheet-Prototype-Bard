import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { COMPACT_MIN_SCROLL_RANGE, canCompactHeader } from "../../scripts/ui/masthead.js";

const head = readFileSync("scripts/render/sara-head.js", "utf8").replace(/\r\n/g, "\n");

function simulate({ docHeight, viewport, shrink, positions }) {
  let compact = false;
  let height = docHeight;
  let flips = 0;
  let y = 0;
  for (const wanted of positions) {
    y = Math.min(wanted, Math.max(0, height - viewport));
    const next = y >= 121 ? true : y <= 15 ? false : compact;
    if (next && !compact && !canCompactHeader(height - viewport)) continue;
    if (next !== compact) {
      height += next ? -shrink : shrink;
      y = Math.min(y, Math.max(0, height - viewport));
      compact = next;
      flips += 1;
    }
  }
  return { flips, compact, y };
}

test("PR34-COMPACT: the header may compact only when the page keeps a scroll range after the shrink", () => {
  assert.equal(COMPACT_MIN_SCROLL_RANGE, 260);
  assert.equal(canCompactHeader(259), false);
  assert.equal(canCompactHeader(260), true);
  assert.equal(canCompactHeader(28), false);
  assert.equal(canCompactHeader(-10), false);
  assert.equal(canCompactHeader(Number.NaN), false);
  assert.equal(canCompactHeader(undefined), false);
});

test("PR34-COMPACT: a short page never flips the header (the Actions tab loop)", () => {
  const result = simulate({ docHeight: 870, viewport: 700, shrink: 211, positions: [10, 60, 130, 140, 130, 100, 130, 128, 60, 130] });
  assert.equal(result.flips, 0);
  assert.equal(result.compact, false);
});

test("PR34-COMPACT: a long page compacts once and stays compact even after the scroll position is clamped", () => {
  const long = simulate({ docHeight: 1268, viewport: 842, shrink: 211, positions: [10, 130, 100, 60, 130, 200] });
  assert.equal(long.flips, 1);
  assert.equal(long.compact, true);
  const edge = simulate({ docHeight: 700 + 260, viewport: 700, shrink: 211, positions: [130, 120, 80, 50] });
  assert.equal(edge.flips, 1);
  assert.equal(edge.compact, true);
});

test("PR34-COMPACT: the loop guard only blocks entering the compact state", () => {
  assert.match(head, /import \{ canCompactHeader \} from "\.\.\/ui\/masthead\.js";/);
  assert.match(head, /const next = nextCompactState\(compact, y\);/);
  assert.match(head, /if \(next && !compact && !canCompactHeader\(document\.documentElement\.scrollHeight - window\.innerHeight\)\) return;/);
  assert.match(head, /compact = next;\s*topbar\.toggleAttribute\("data-compact", compact\);/);
});
