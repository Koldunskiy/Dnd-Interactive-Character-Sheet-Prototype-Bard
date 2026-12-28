import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { character as aurelia } from "../../data/character.js";
import { sara } from "../../data/sara.js";
import { edvin } from "../../data/edvin.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";

const CASES = { aurelia, sara, edvin };

for (const [name, data] of Object.entries(CASES)) {
  test(`full derived snapshot stays unchanged: ${name}`, () => {
    const expected = JSON.parse(
      readFileSync(new URL(`../snapshots/derived/${name}.json`, import.meta.url), "utf8"),
    );
    assert.ok(Object.keys(expected).length > 20, `${name}: snapshot looks empty`);
    const actual = JSON.parse(JSON.stringify(getDerivedStats(structuredClone(data))));
    assert.deepEqual(actual, expected);
  });
}
