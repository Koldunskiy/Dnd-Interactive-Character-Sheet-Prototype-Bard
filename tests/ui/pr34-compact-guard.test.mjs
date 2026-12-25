import test from "node:test";
import assert from "node:assert/strict";
import {
  COMPACT_MIN_SCROLL_RANGE,
  canCompactHeader,
} from "../../scripts/ui/masthead.js";

test("PERF-FIX1: compact header exports the 260px scroll-range threshold", () => {
  assert.equal(COMPACT_MIN_SCROLL_RANGE, 260);
  assert.equal(canCompactHeader(259), false);
  assert.equal(canCompactHeader(260), true);
  assert.equal(canCompactHeader(261), true);
});

test("PERF-FIX1: compact guard rejects short scroll ranges and invalid values", () => {
  const positions = [10, 60, 100, 128, 130, 140];
  const positionsShort = [10, 60, 100, 130, 200];
  const positionsLower = [50, 80, 120, 130];
  for (const position of [...positions, ...positionsShort, ...positionsLower]) {
    assert.equal(canCompactHeader(position), false);
  }
  assert.equal(canCompactHeader(Number.NaN), false);
  assert.equal(canCompactHeader(Infinity), false);
  assert.equal(canCompactHeader("not-a-number"), false);
});

test("PERF-FIX1: compact guard accepts finite ranges at and above the threshold", () => {
  assert.equal(canCompactHeader("260"), true);
  assert.equal(canCompactHeader(260), true);
  assert.equal(canCompactHeader(1000), true);
  assert.equal(canCompactHeader(-1), false);
  assert.equal(canCompactHeader(null), false);
});
