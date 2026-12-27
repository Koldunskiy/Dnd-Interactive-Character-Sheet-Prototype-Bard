import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { COMPACT_MIN_SCROLL_RANGE, canCompactHeader } from "../../scripts/ui/masthead.js";
import { compactThreshold, nextCompactState } from "../../scripts/render/sara-head.js";

const head = readFileSync("scripts/render/sara-head.js", "utf8").replace(/\r\n/g, "\n");

function simulate({ range, positions }) {
  let compact = false;
  let flips = 0;
  for (const wanted of positions) {
    const y = Math.min(wanted, Math.max(0, range));
    const next = nextCompactState(compact, y, compactThreshold(range));
    if (next !== compact) {
      compact = next;
      flips += 1;
    }
  }
  return { flips, compact };
}

test("PR34-COMPACT: the legacy range helper keeps its contract", () => {
  assert.equal(COMPACT_MIN_SCROLL_RANGE, 260);
  assert.equal(canCompactHeader(259), false);
  assert.equal(canCompactHeader(260), true);
  assert.equal(canCompactHeader(28), false);
  assert.equal(canCompactHeader(-10), false);
  assert.equal(canCompactHeader(Number.NaN), false);
  assert.equal(canCompactHeader(undefined), false);
});

test("HDR-03: the compact threshold follows the scroll range", () => {
  assert.equal(compactThreshold(undefined), Number.POSITIVE_INFINITY);
  assert.equal(compactThreshold(Number.NaN), Number.POSITIVE_INFINITY);
  assert.equal(compactThreshold(47), Number.POSITIVE_INFINITY);
  assert.equal(compactThreshold(48), 24);
  assert.equal(compactThreshold(100), 50);
  assert.equal(compactThreshold(280), 140);
  assert.equal(compactThreshold(1000), 140);
});

test("HDR-03: nextCompactState honours the threshold and keeps 140 by default", () => {
  assert.equal(nextCompactState(false, 49, 50), false);
  assert.equal(nextCompactState(false, 50, 50), true);
  assert.equal(nextCompactState(true, 16, 50), true);
  assert.equal(nextCompactState(true, 15, 50), false);
  assert.equal(nextCompactState(false, 139), false);
  assert.equal(nextCompactState(false, 140), true);
  assert.equal(nextCompactState(false, 500, Number.POSITIVE_INFINITY), false);
});

test("HDR-03: a short page compacts past half of its range and never loops", () => {
  const quiet = simulate({ range: 100, positions: [10, 30, 49, 40, 20, 30, 49] });
  assert.equal(quiet.flips, 0);
  assert.equal(quiet.compact, false);
  const short = simulate({ range: 100, positions: [10, 60, 100, 80, 60, 40, 20] });
  assert.equal(short.flips, 1);
  assert.equal(short.compact, true);
  const back = simulate({ range: 100, positions: [10, 60, 100, 20, 10, 60] });
  assert.equal(back.flips, 3);
  const tiny = simulate({ range: 30, positions: [0, 10, 30, 15, 0] });
  assert.equal(tiny.flips, 0);
});

test("HDR-03: a long page compacts once and expands once", () => {
  const long = simulate({ range: 600, positions: [10, 130, 141, 139, 100, 16, 15] });
  assert.equal(long.flips, 2);
  assert.equal(long.compact, false);
});

test("HDR-03: the head script uses the threshold and no longer depends on the legacy range guard", () => {
  assert.match(head, /export function compactThreshold\(range\) \{/);
  assert.match(head, /const next = nextCompactState\(compact, y, compactThreshold\(document\.documentElement\.scrollHeight - window\.innerHeight\)\);/);
  assert.match(head, /if \(next === compact\) return;/);
  assert.match(head, /compact = next;\s*topbar\.toggleAttribute\("data-compact", compact\);/);
  assert.doesNotMatch(head, /canCompactHeader/);
});
