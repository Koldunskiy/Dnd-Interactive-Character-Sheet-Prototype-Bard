import test from "node:test";
import assert from "node:assert/strict";

import {
  collectNestedRuleBlocks,
  findBlocks,
  parseRuleBlocks,
} from "./css-blocks.mjs";

test("CSS rule block helpers parse, collect nested blocks, and match exact selector sets", () => {
  const css = `
    .outside { color: red; }
    @media (max-width: 20px) {
      body.scope .one { width: 1px; }
      body.scope .one, body.scope .two { width: 2px; }
    }
  `;

  assert.equal(parseRuleBlocks(css).length, 2);
  assert.equal(collectNestedRuleBlocks(css).filter(({ prelude }) =>
    prelude === "body.scope .one").length, 1);

  const exact = findBlocks(
    css,
    [".one", ".two"],
    "body.scope ",
  );
  assert.equal(exact.length, 1);
  assert.match(exact[0].body, /width:\s*2px/);
  assert.equal(findBlocks(css, [".one"], "body.scope").length, 1);
  assert.equal(findBlocks(css, [".one", ".two", ".three"], "body.scope").length, 0);
});
