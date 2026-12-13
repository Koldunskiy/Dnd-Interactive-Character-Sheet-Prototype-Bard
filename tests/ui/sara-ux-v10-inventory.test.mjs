import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sara } from "../../data/sara.js";
import { character as aurelia } from "../../data/character.js";
import * as inv from "../../scripts/render/render-inventory.js";

test("Sara inventory matches the inventory stage markup", () => {
  const state = structuredClone(sara);
  state.inventory.items = [
    ...state.inventory.items,
    { id: "torches", name: "Факелы", quantity: 10, stackable: true },
    { id: "healing-potion", name: "Зелье исцеления", type: "consumable", quantity: 2,
      consumable: { kind: "healing-potion", potionId: "healing-potion" } },
  ];
  state.inventory.items[0].equipped = true;
  state.inventory.items[0].attuned = true;
  const markup = inv.renderInventoryMarkup(state);

  assert.match(markup, /<header class="head sara-tab-heading"/);
  assert.match(markup, /<div class="main sara-inventory-main">/);
  assert.equal((markup.match(/<section class="stat sara-inventory-stat">/g) ?? []).length, 2);
  assert.match(markup, /<input type="search"[^>]*placeholder="Поиск предмета"[^>]*aria-label="Поиск предмета"/);
  assert.doesNotMatch(markup, /<label[^>]*>Поиск предмета/);
  assert.equal((markup.match(/<div class="chips sara-inventory-filters"/g) ?? []).length, 1);
  assert.equal((markup.match(/data-inventory-filter=/g) ?? []).length, 5);
  assert.match(markup, /class="sara-chip sel"[^>]*data-inventory-filter="all"/);
  assert.match(markup, /<div class="inventory-list">/);
  assert.doesNotMatch(markup, /inventory-item-group|<aside\b/);

  const card = (id) => {
    const at = markup.indexOf(`data-item-id="${id}"`);
    const start = markup.lastIndexOf('<article class="inventory-item-card', at);
    return markup.slice(start, markup.indexOf("</article>", start));
  };
  assert.match(card("amulet-of-health"), /<article class="inventory-item-card item /);
  assert.match(card("amulet-of-health"), /class="inventory-item-main r"/);
  assert.match(card("amulet-of-health"), /class="t inventory-item-toggle"/);
  assert.match(card("amulet-of-health"), /class="inventory-item-expandable det"/);
  assert.match(card("amulet-of-health"), /class="eq inventory-main-button inventory-equip-toggle on"/);
  assert.match(card("healing-potion"), /class="primary inventory-main-button"/);
  assert.match(card("healing-potion"), />Выпить</);
  assert.match(card("healing-potion"), /Зелье исцеления ×2/);
  assert.match(card("torches"), /class="inventory-main-control inventory-stepper step"/);
});

test("Sara effect lines and filter selection use the exact values", () => {
  inv.setInventoryFilter("all");
  const belt = structuredClone(sara.inventory.items[2]);
  const amulet = structuredClone(sara.inventory.items[0]);
  const claws = structuredClone(sara.inventory.items[1]);
  assert.equal(inv.renderSaraItemEffectLine(belt),
    "+2 к СЛ спасбросков ци-способностей. · 1/1 · Долгий отдых");
  assert.equal(inv.renderSaraItemEffectLine(amulet),
    "Эффективное Телосложение равно 19, если базовое значение ниже 19.");
  assert.equal(inv.renderSaraItemEffectLine({ id: "plain", name: "Просто предмет", quantity: 1 }),
    "Предмет");

  const chips = ["all", "equipped", "weapon", "consumable", "other"].map((value) => {
    const chip = {
      value,
      pressed: null,
      sel: false,
      setAttribute(name, nextValue) { if (name === "aria-pressed") this.pressed = nextValue; },
      getAttribute(name) { return name === "data-inventory-filter" ? this.value : null; },
      classList: null,
    };
    chip.classList = { toggle(name, active) { if (name === "sel") chip.sel = active; } };
    return chip;
  });
  const panel = {
    querySelector: () => null,
    querySelectorAll(selector) {
      if (selector === "[data-inventory-filter]") return chips;
      if (selector === ".inventory-item-card") return [];
      return [];
    },
  };
  inv.setInventoryFilter("weapon");
  inv.updateInventorySearchVisibility(panel);
  assert.equal(chips.find((chip) => chip.value === "weapon").pressed, "true");
  assert.equal(chips.find((chip) => chip.value === "weapon").sel, true);
  inv.setInventoryFilter("all");
});

test("Aurelia inventory remains byte-for-byte identical to the golden fixture", () => {
  const golden = readFileSync(new URL("../helpers/fixtures/aurelia-inventory.golden.html", import.meta.url), "utf8");
  const actual = inv.renderInventoryMarkup(structuredClone(aurelia)).replace(/\r\n/g, "\n");
  const normalizedGolden = golden.replace(/\r\n/g, "\n");
  assert.equal(actual, normalizedGolden);
});
