import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { sara } from "../../data/sara.js";
import { renderInventoryMarkup } from "../../scripts/render/render-inventory.js";
import { renderSaraLoreMarkup } from "../../scripts/render/render-lore.js";
import { SARA_LORE } from "../../data/sara-lore.js";

const root = resolve(import.meta.dirname, "../..");

test("Sara v11 tabs preserve hooks and use icon markup", async () => {
  const inventory = renderInventoryMarkup(structuredClone(sara));
  assert.match(inventory, /data-inventory-filter=/);
  assert.match(inventory, /data-sara-inventory-search/);
  assert.match(inventory, /inventory-item-toggle/);
  assert.match(inventory, /data-action="inventory-toggle-equipped"/);
  assert.match(inventory, /Настроено<br><b>2 \/ 3<\/b>/);

  const lore = renderSaraLoreMarkup(SARA_LORE, "");
  assert.match(lore.markup, /sara-lore-brief/);
  assert.match(lore.markup, /sara-lore-group-past/);
  assert.match(lore.markup, /<mark>|О биографии/);

  const techniques = await readFile(resolve(root, "scripts/render/render-techniques.js"), "utf8");
  assert.match(techniques, /data-technique-card/);
  assert.match(techniques, /data-technique-toggle=/);
  assert.match(techniques, /data-technique-activation=/);

  for (const markup of [inventory, lore.markup]) {
    assert.doesNotMatch(markup, /undefined|null\b/);
  }
});

test("Sara v11 tabs CSS is cascade-safe and contains no glyph icons or forbidden colors", async () => {
  const css = await readFile(resolve(root, "styles/sara-ux-v11-tabs.css"), "utf8");
  for (const selector of [
    "body.sara-ux.sara-ux.sara-ux.sx-v11",
    ".sara-empty-state",
    ".inventory-stepper",
    "details.card",
    "mark",
  ]) {
    assert.ok(css.includes(selector), `missing ${selector}`);
  }
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|var\(--(?:bg|card|card2|line|text|muted|gold|gold2|wine|wine2|ok|bad)\)/);

  const loreSource = await readFile(resolve(root, "scripts/render/render-lore.js"), "utf8");
  const inventorySource = await readFile(resolve(root, "scripts/render/render-inventory.js"), "utf8");
  const techniquesSource = await readFile(resolve(root, "scripts/render/render-techniques.js"), "utf8");
  for (const source of [loreSource, inventorySource, techniquesSource]) {
    assert.doesNotMatch(source, /▾|▴|●|[＋]/u);
  }
  assert.match(loreSource, /from "\.\/icons\.js"/);
  assert.match(inventorySource, /from "\.\/icons\.js"/);
  assert.doesNotMatch(techniquesSource, /from "\.\/icons\.js"/);
});
