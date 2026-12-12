import test from "node:test";
import assert from "node:assert/strict";

import { SARA_LORE } from "../../data/sara-lore.js";
import * as lore from "../../scripts/render/render-lore.js";

test("lore title parsing and grouped biography", () => {
  assert.deepEqual(lore.parseLoreSectionTitle("12. Сигил"), { number: 12, name: "Сигил" });
  assert.deepEqual(lore.parseLoreSectionTitle("Без номера"), { number: null, name: "Без номера" });

  const grouped = lore.groupLoreSections(SARA_LORE);
  assert.equal(grouped.brief.number, 17);
  assert.deepEqual(grouped.groups.map((group) => group.label), [
    "Прошлое",
    "Видения и побег",
    "Сейчас",
    "Для разговора с мастером",
  ]);
  assert.deepEqual(grouped.groups.map((group) => group.sections.length), [8, 4, 2, 2]);

  const copy = structuredClone(SARA_LORE);
  copy.sections.push({ title: "Без номера", text: "x" });
  const withUnnumbered = lore.groupLoreSections(copy);
  assert.ok(withUnnumbered.groups[0].sections.some((section) => section.title === "Без номера"));
});

test("lore text rendering escapes and highlights", () => {
  const rendered = lore.renderLoreText("### Орвен\n\nАбзац 1\n\nАбзац 2\n- пункт А\n- пункт Б");
  assert.match(rendered, /<h4>Орвен<\/h4>/);
  assert.equal((rendered.match(/<p>/g) ?? []).length, 2);
  assert.equal((rendered.match(/<ul>/g) ?? []).length, 1);
  assert.equal((rendered.match(/<li>/g) ?? []).length, 2);
  assert.match(lore.renderLoreText("<script>", ""), /&lt;script&gt;/);

  const markup = lore.renderSaraLoreMarkup(SARA_LORE, "");
  assert.match(markup.markup, /Настоящее имя:/);
});

test("Sara lore markup starts with brief and has four closed groups", () => {
  const result = lore.renderSaraLoreMarkup(SARA_LORE, "");
  assert.equal((result.markup.match(/data-profile-disclosure="sara-lore-brief"/g) ?? []).length, 1);
  assert.match(result.markup, /data-profile-disclosure="sara-lore-brief"[^>]*open/);
  assert.match(result.markup, /<h2 data-sara-key="lore-brief-heading">Кратко<\/h2>/);
  assert.doesNotMatch(result.markup, /info-card/);
  assert.ok(result.markup.indexOf('data-profile-disclosure="sara-lore-brief"') <
    result.markup.indexOf('data-profile-disclosure="sara-lore-group-past"'));

  for (const id of ["past", "visions", "now", "gm"]) {
    assert.match(result.markup, new RegExp(`data-profile-disclosure="sara-lore-group-${id}"`));
  }
  assert.doesNotMatch(result.markup, /История и характер/);
  assert.match(result.markup, /О биографии/);
  assert.ok(result.markup.lastIndexOf("О биографии") > result.markup.lastIndexOf("sara-lore-group-gm"));
  const about = [...result.markup.matchAll(/<details[^>]*data-profile-disclosure="sara-lore-about"[^>]*>/g)];
  assert.equal(about.length, 1);
  assert.doesNotMatch(about[0][0], /\bopen\b/);
});

test("Sara lore search highlights matches and handles no matches", () => {
  const edren = lore.renderSaraLoreMarkup(SARA_LORE, "Эдрен");
  assert.ok(edren.matches > 0);
  assert.match(edren.markup, /<mark>Эдрен<\/mark>/);
  assert.doesNotMatch(edren.markup, /data-lore-match="false"/);

  for (const query of ["(", "a.b*"]) {
    const result = lore.renderSaraLoreMarkup(SARA_LORE, query);
    assert.equal(result.matches, 0);
  }
  const escaped = lore.renderSaraLoreMarkup(SARA_LORE, "<b>");
  assert.doesNotMatch(escaped.markup, /<b>/);

  const noMatch = lore.renderSaraLoreMarkup(SARA_LORE, "zzzzzz-нет-такого", 0);
  assert.equal(noMatch.matches, 0);
  assert.match(noMatch.markup, /Ничего не найдено/);
});

test("lore note previews are capped consistently", () => {
  assert.equal(lore.notePreview("a".repeat(200)).length, 91);
  assert.equal(lore.notePreview("Короткий текст"), "Короткий текст");
  assert.equal(lore.notePreview(""), "Нет текста.");
});
