import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CRITICAL_PATHS,
  criticalConflicts,
  diffPaths,
  isCritical,
  pathsOverlap
} from "../../scripts/sync/critical-paths.js";

const VECTORS = JSON.parse(
  readFileSync(new URL("../../../docs/sync-test-vectors.json", import.meta.url), "utf8")
);
const SERVER_RULES = readFileSync(
  new URL("../../../backend/app/services/sync_rules.py", import.meta.url),
  "utf8"
);

test("the critical list equals the shared vectors", () => {
  assert.deepEqual([...CRITICAL_PATHS], VECTORS.critical_paths);
});

test("the critical list equals the server constant", () => {
  const block = SERVER_RULES.match(/CRITICAL_PATHS: tuple\[str, \.\.\.\] = \(([\s\S]*?)\n\)/);
  assert.ok(block, "CRITICAL_PATHS block is present in sync_rules.py");
  const serverPaths = [...block[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(serverPaths, [...CRITICAL_PATHS]);
});

for (const entry of VECTORS.overlap_cases) {
  test(`overlap vector: ${entry.a} | ${entry.b}`, () => {
    assert.equal(pathsOverlap(entry.a, entry.b), entry.overlap);
    assert.equal(pathsOverlap(entry.b, entry.a), entry.overlap);
  });
}

for (const entry of VECTORS.critical_cases) {
  test(`critical vector: ${entry.path}`, () => {
    assert.equal(isCritical(entry.path), entry.critical);
  });
}

for (const entry of VECTORS.diff_cases) {
  test(`diff vector: ${JSON.stringify(entry.new)}`, () => {
    assert.deepEqual(diffPaths(entry.old, entry.new), entry.paths);
  });
}

for (const entry of VECTORS.conflict_cases) {
  test(`conflict vector: ${entry.name}`, () => {
    assert.deepEqual(criticalConflicts(entry.patch, entry.server), entry.conflicts);
  });
}
