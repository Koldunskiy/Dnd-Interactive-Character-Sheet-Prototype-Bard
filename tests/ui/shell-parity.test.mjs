import test from "node:test";
import assert from "node:assert/strict";

import { character as aurelia } from "../../data/character.js";
import { edvin } from "../../data/edvin.js";
import { sara } from "../../data/sara.js";
import { renderInventoryMarkup } from "../../scripts/render/render-inventory.js";

test("sheet inventory structure shares the unified markers", () => {
  for (const character of [sara, aurelia, edvin]) {
    const markup = renderInventoryMarkup(character);
    assert.match(markup, /inventory-list/);
  }
});
