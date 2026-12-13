import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sara } from "../../data/sara.js";
import { character as aurelia } from "../../data/character.js";
import * as inv from "../../scripts/render/render-inventory.js";

const text = (markup) => markup.replace(/<[^>]*>/g, " ");
const cardOf = (markup, id) => {
  const at = markup.indexOf(`data-item-id="${id}"`);
  const start = markup.lastIndexOf('<article class="inventory-item-card', at);
  return markup.slice(start, markup.indexOf("</article>", start));
};
const before = (card) => card.slice(0, card.indexOf('class="inventory-item-expandable'));

function fixtureState() {
  const state = structuredClone(sara);
  state.inventory.currencyStatus = "Не заполнено";
  state.inventory.items = [
    { id: "torches", name: "Факелы", quantity: 10, stackable: true },
    { id: "healing-potion", name: "Зелье исцеления", type: "consumable", quantity: 2, consumable: { kind: "healing-potion", potionId: "healing-potion" } },
    { id: "empty-potion", name: "Пустое зелье", type: "consumable", quantity: 0, consumable: { kind: "healing-potion", potionId: "healing-potion" } },
    { id: "club", name: "Дубинка", type: "weapon", weapon: { attackStat: "strength", damageDice: "1d4", damageType: "bludgeoning" }, equipped: true, quantity: 1 },
    { id: "ring", name: "Кольцо", type: "misc", rarity: "rare", tags: ["magic", "магическое"], requiresAttunement: true, attuned: true, equipped: false, quantity: 1 },
  ];
  return state;
}

test("U2.1-U2.6: Sara inventory controls, categories and Russian labels", () => {
  const state = fixtureState();
  const markup = inv.renderInventoryMarkup(state);

  const torches = before(cardOf(markup, "torches"));
  assert.equal((torches.match(/data-action="inventory-quantity-adjust"/g) ?? []).length, 2);
  assert.equal((torches.match(/data-quantity-delta="-1"/g) ?? []).length, 1);
  assert.equal((torches.match(/data-quantity-delta="1"/g) ?? []).length, 1);
  assert.match(torches, />10<\//);

  const zeroTorches = fixtureState();
  zeroTorches.inventory.items[0].quantity = 0;
  const zeroMarkup = inv.renderInventoryMarkup(zeroTorches);
  assert.match(before(cardOf(zeroMarkup, "torches")), /data-quantity-delta="-1"[^>]*disabled/);

  const potion = before(cardOf(markup, "healing-potion"));
  assert.equal((potion.match(/data-action="open-potion-use"/g) ?? []).length, 1);
  assert.match(potion, /data-command-id="potion-use:healing-potion:healing-potion"/);
  assert.match(potion, />Выпить</);
  assert.match(potion, /×2/);
  assert.doesNotMatch(potion, /data-action="inventory-quantity-adjust"/);
  assert.doesNotMatch(before(cardOf(markup, "empty-potion")), /data-action="open-potion-use"/);

  const club = before(cardOf(markup, "club"));
  assert.match(club, />Надето</);
  assert.match(club, /aria-pressed="true"/);
  assert.match(club, /data-desired="unequip"/);
  const unequipped = fixtureState();
  unequipped.inventory.items[3].equipped = false;
  const clubOff = before(cardOf(inv.renderInventoryMarkup(unequipped), "club"));
  assert.match(clubOff, />Надеть</);
  assert.match(clubOff, /data-desired="equip"/);

  for (const id of ["torches", "healing-potion", "empty-potion", "club", "ring"]) {
    const card = cardOf(markup, id);
    assert.equal((card.match(/data-action="inventory-toggle-expand"/g) ?? []).length, 1);
    assert.match(card, /inventory-item-toggle[^>]*>[\s\S]*?<span class="inventory-item-title">/);
  }

  const plainText = text(markup);
  assert.doesNotMatch(plainText, /\b(misc|rare|magic)\b/);
  assert.match(plainText, /Редкий/);
  assert.match(plainText, /магическое/);

  assert.equal((markup.match(/data-inventory-filter=/g) ?? []).length, 5);
  for (const filter of ["all", "equipped", "weapon", "consumable", "other"]) {
    assert.equal((markup.match(new RegExp(`data-inventory-filter="${filter}"`, "g")) ?? []).length, 1);
  }
  assert.equal((markup.match(/data-inventory-filter="[^"]+" aria-pressed="true"/g) ?? []).length, 1);
  assert.match(markup, /data-inventory-filter="all" aria-pressed="true"/);
  assert.match(markup, /data-item-id="club"[^>]*data-inventory-category="weapon"/);
  assert.match(markup, /data-item-id="torches"[^>]*data-inventory-category="consumable"/);
  assert.match(markup, /data-item-id="healing-potion"[^>]*data-inventory-category="consumable"/);
  assert.match(markup, /data-item-id="ring"[^>]*data-inventory-category="other"/);
  assert.equal(inv.getInventoryItemCategory(state.inventory.items[3]), "weapon");
  assert.equal(inv.getInventoryItemCategory(state.inventory.items[0]), "consumable");
  assert.equal(inv.getInventoryItemCategory(state.inventory.items[4]), "other");
});

test("U2.7-U2.10: Sara inventory filters, layout and Aurelia golden", () => {
  const equipped = { textContent: "Дубинка", hidden: false, dataset: { inventoryCategory: "weapon", inventoryEquipped: "true" } };
  const consumable = { textContent: "Зелье исцеления", hidden: false, dataset: { inventoryCategory: "consumable", inventoryEquipped: "false" } };
  const groups = [
    { hidden: false, querySelectorAll: () => [equipped] },
    { hidden: false, querySelectorAll: () => [consumable] },
  ];
  const input = { value: "" };
  const empty = { hidden: false };
  const panel = {
    querySelector(selector) {
      if (selector === "[data-sara-inventory-search]") return input;
      if (selector === "[data-inventory-search-empty]") return empty;
      return null;
    },
    querySelectorAll(selector) {
      if (selector === ".inventory-item-card") return [equipped, consumable];
      if (selector === ".inventory-item-group") return groups;
      return [];
    },
  };

  try {
    inv.setInventoryFilter("consumable");
    inv.updateInventorySearchVisibility(panel);
    assert.equal(equipped.hidden, true);
    assert.equal(consumable.hidden, false);
    assert.deepEqual(groups.map((group) => group.hidden), [true, false]);

    inv.setInventoryFilter("equipped");
    inv.updateInventorySearchVisibility(panel);
    assert.equal(equipped.hidden, false);
    assert.equal(consumable.hidden, true);

    inv.setInventoryFilter("all");
    inv.updateInventorySearchVisibility(panel);
    assert.equal(equipped.hidden, false);
    assert.equal(consumable.hidden, false);
  } finally {
    inv.setInventoryFilter("all");
  }

  const markup = inv.renderInventoryMarkup(fixtureState());
  assert.doesNotMatch(markup, /<aside\b/);
  assert.match(markup, /<span class="sara-inventory-wallet">Кошелёк<br><b>Не заполнено<\/b><\/span>/);
  assert.match(markup, /data-action="open-currency-editor"[^>]*>[\s\S]*Изменить/);
  assert.match(markup, /Настроено<br><b>1 \/ 3<\/b>/);
  assert.match(markup, /data-action="add-sara-canonical-belt"/);
  assert.match(markup, /<details class="sara-details sara-inventory-editors">/);
  assert.doesNotMatch(markup, /<details class="sara-details sara-inventory-editors"[^>]*open/);
  assert.match(markup, /Заметки о снаряжении/);

  const withBelt = fixtureState();
  withBelt.inventory.items.push({ id: "dragonhide-belt-plus-2", name: "Пояс", quantity: 1 });
  assert.doesNotMatch(inv.renderInventoryMarkup(withBelt), /data-action="add-sara-canonical-belt"/);

  assert.doesNotMatch(markup, /inventory-list--flat/);
  inv.setInventoryFilter("weapon");
  assert.match(inv.renderInventoryMarkup(fixtureState()), /inventory-list--flat/);
  inv.setInventoryFilter("all");

  const golden = readFileSync(new URL("../helpers/fixtures/aurelia-inventory.golden.html", import.meta.url), "utf8");
  const actual = inv.renderInventoryMarkup(structuredClone(aurelia)).replace(/\r\n/g, "\n");
  const normalizedGolden = golden.replace(/\r\n/g, "\n");
  assert.equal(actual, normalizedGolden);
});
