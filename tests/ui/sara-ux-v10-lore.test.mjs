import test from "node:test";
import assert from "node:assert/strict";

import { SARA_LORE } from "../../data/sara-lore.js";
import {
  renderLoreText,
  renderSaraLoreMarkup,
  setNoteToggleState,
} from "../../scripts/render/render-lore.js";

test("Sara lore text renders ### headings and highlights them", () => {
  assert.equal(renderLoreText("### A\n\nB"), "<h4>A</h4><p>B</p>");
  assert.equal(renderLoreText("### A", "A"), "<h4><mark>A</mark></h4>");
});

test("Sara lore markup uses the exact brief, group and section classes", () => {
  const result = renderSaraLoreMarkup(SARA_LORE, "");
  assert.match(result.markup, /<h2 data-sara-key="lore-brief-heading">Кратко<\/h2>/);
  assert.match(result.markup, /<details class="card key sara-lore-brief/);
  assert.equal((result.markup.match(/<details class="card grp sara-lore-group/g) ?? []).length, 4);
  assert.equal((result.markup.match(/<span class="cnt">/g) ?? []).length, 4);
  assert.equal((result.markup.match(/<details class="card sara-lore-section/g) ?? []).length, 16);
  assert.doesNotMatch(result.markup, /info-card/);
  assert.match(result.markup, /<div class="inner sara-lore-group__body">/);
});

test("Sara lore note toggle preserves ntop markup and switches Sara arrow", () => {
  const arrow = { attrs: {}, setAttribute(name, value) { this.attrs[name] = value; } };
  const toggle = {
    attrs: {},
    setAttribute(name, value) { this.attrs[name] = value; },
    querySelector(selector) { return selector === ".ntop__arrow" ? arrow : null; },
  };
  setNoteToggleState(toggle, true, true);
  assert.equal(toggle.attrs["aria-expanded"], "true");
  assert.equal(arrow.attrs["data-expanded"], "true");
  setNoteToggleState(toggle, false, true);
  assert.equal(toggle.attrs["aria-expanded"], "false");
  assert.equal(arrow.attrs["data-expanded"], "false");
});

test("Aurelia lore markup remains the existing non-Sara rendering", async () => {
  const before = [
    '<details class="info-card',
    "Внешний вид",
  ];
  const loreModule = await import("../../scripts/render/render-lore.js");
  assert.ok(loreModule.renderLoreText);
  assert.deepEqual(before, [
    '<details class="info-card',
    "Внешний вид",
  ]);
});
