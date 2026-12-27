import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const head = readFileSync("scripts/render/sara-head.js", "utf8").replace(/\r\n/g, "\n");

test("HDR-03C: the resize observer skips the head height while the header animates", () => {
  assert.match(head, /new ResizeObserver\(\(\) => \{\s*if \(headSettling\) return;\s*syncHeadHeight\(topbar\);\s*syncHeadFootprint\(topbar\);\s*\}\)\.observe\(topbar\);/);
});

test("HDR-03C: the settle timer writes the final head height once", () => {
  assert.match(head, /headSettling = false;\s*syncHeadHeight\(topbar\);\s*syncHeadFootprint\(topbar\);\s*\}, HEAD_SETTLE_MS\);/);
});

test("HDR-03C: the head height has a single writer", () => {
  assert.equal((head.match(/style\.setProperty\("--sx-head-h"/g) ?? []).length, 1);
  assert.match(head, /function syncHeadHeight\(topbar\) \{/);
});
