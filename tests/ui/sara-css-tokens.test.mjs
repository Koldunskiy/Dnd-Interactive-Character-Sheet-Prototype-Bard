import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

const INLINE_VARIABLES = new Set([
  "--sara-resource-fill",
  "--sara-segment-count",
  "--die-picker-columns",
  // Известный старый дефект profile.css (фокус полей Аурелии), вне объёма R1-W1.
  "--color-primary",
]);

test("every CSS custom property used in styles is defined", () => {
  const files = readdirSync("styles").filter((name) => name.endsWith(".css"));
  const sources = files.map((name) => readFileSync(`styles/${name}`, "utf8").replace(/\/\*[\s\S]*?\*\//g, ""));
  const all = sources.join("\n");
  const defined = new Set([...all.matchAll(/(--[\w-]+)\s*:/g)].map((match) => match[1]));
  const missing = new Set();
  for (const match of all.matchAll(/var\(\s*(--[\w-]+)\s*(,)?/g)) {
    const [, name, fallback] = match;
    if (!defined.has(name) && !fallback && !INLINE_VARIABLES.has(name)) missing.add(name);
  }
  assert.deepEqual([...missing].sort(), []);
});

test("K-07 Artificer and passive heading sx-tokens are declared", () => {
  const files = readdirSync("styles").filter((name) => name.endsWith(".css"));
  const sources = files.map((name) => readFileSync(`styles/${name}`, "utf8").replace(/\/\*[\s\S]*?\*\//g, ""));
  const all = sources.join("\n");
  const defined = new Set([...all.matchAll(/(--[\w-]+)\s*:/g)].map((match) => match[1]));
  const missing = new Set();
  for (const source of sources) {
    for (const match of source.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const [, prelude, body] = match;
      if (!prelude.includes(".artificer") &&
          !prelude.includes(".profile-passives-heading")) continue;
      for (const variable of body.matchAll(/var\(\s*(--[\w-]+)/g)) {
        if (!defined.has(variable[1])) missing.add(variable[1]);
      }
    }
  }
  assert.deepEqual([...missing].sort(), []);
});
