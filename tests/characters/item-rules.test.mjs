import test from "node:test";
import assert from "node:assert/strict";

import { edvin } from "../../data/edvin.js";
import { sara } from "../../data/sara.js";
import { character as aurelia } from "../../data/character.js";
import {
  getAttunementLimit,
  isAttunableItem,
  isEquippableItem,
} from "../../scripts/rules/item-rules.js";
import { renderInventoryMarkup } from "../../scripts/render/render-inventory.js";

test("item flags are resolved from item rules", () => {
  for (const id of ["amulet-of-health", "dragonhide-belt-plus-2", "insignia-of-claws",
    "arcane-armor-boots", "arcane-armor-helm", "floating-sphere", "living-gloves"]) {
    assert.equal(isEquippableItem({ id }), true, id);
  }
  for (const id of ["amulet-of-health", "dragonhide-belt-plus-2",
    "arcane-armor-boots", "arcane-armor-helm"]) {
    assert.equal(isAttunableItem({ id }), true, id);
  }
});

test("attunement limits follow character state", () => {
  assert.equal(getAttunementLimit(edvin), 4);
  assert.equal(getAttunementLimit(sara), 3);
  assert.equal(getAttunementLimit(aurelia), 3);
});

test("Edvin inventory renders equippable and attunable controls", () => {
  const markup = renderInventoryMarkup(edvin);
  assert.equal((markup.match(/Надето/g) ?? []).length >= 3, true);
  assert.equal((markup.match(/data-action="inventory-toggle-attuned"/g) ?? []).length, 3);
});
