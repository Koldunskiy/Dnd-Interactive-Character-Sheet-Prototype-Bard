import test from "node:test";
import assert from "node:assert/strict";

import { normalizeNames } from "./snapshot.mjs";

test("normalizeNames replaces names deterministically in HTML", () => {
  const html = "<h1>Сара Веларис</h1><p>Сара и Аурелия</p>";
  assert.equal(
    normalizeNames(html, {
      "Сара Веларис": "Character One",
      "Сара": "One",
      "Аурелия": "Character Two",
    }),
    "<h1>Character One</h1><p>One и Character Two</p>",
  );
});
