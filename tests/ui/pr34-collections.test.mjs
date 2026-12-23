import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { character as aurelia } from "../../data/character.js";
import { edvin } from "../../data/edvin.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import { renderSpells } from "../../scripts/render/render-spells.js";
import { renderSpellLibrary } from "../../scripts/render/render-spell-library.js";
import { renderInfusionsPanel } from "../../scripts/render/render-infusions.js";

const PREFIX = "body.sara-ux.sara-ux.sara-ux.sx-v11.sx-v12";

function spellsHtml(character) {
  const root = { innerHTML: "" };
  renderSpells(root, structuredClone(character), getDerivedStats(character));
  return root.innerHTML;
}

function libraryHtml(character, spellLibrary = {}) {
  const copy = structuredClone(character);
  copy.ui = { ...(copy.ui ?? {}), spellLibrary: { ...(copy.ui?.spellLibrary ?? {}), ...spellLibrary } };
  const root = { innerHTML: "" };
  renderSpellLibrary(root, copy, getDerivedStats(copy));
  return root.innerHTML;
}

test("the spells tab has circle links and every link has its section", () => {
  for (const character of [aurelia, edvin]) {
    const html = spellsHtml(character);
    assert.match(html, /<nav class="magic-circles" aria-label="Перейти к кругу заклинаний">/);
    const targets = [...html.matchAll(/<a href="#(magic-[^"]+)"/g)].map((match) => match[1]);
    assert.ok(targets.includes("magic-cantrips"));
    assert.ok(targets.length >= 2);
    for (const target of targets) assert.ok(html.includes(`id="${target}"`), target);
    const sections = [...html.matchAll(/<section class="panel-section panel-section--spells" id="(magic-[^"]+)"/g)].map((match) => match[1]);
    assert.deepEqual(sections.sort(), [...targets].sort());
  }
});

test("the spell library has collapsible filters, a counter and a clearer empty text", () => {
  const html = libraryHtml(aurelia);
  assert.equal((html.match(/<details class="library-filter">/g) ?? []).length, 2);
  assert.match(html, /<summary>Все круги<\/summary>/);
  assert.match(html, /<summary>Все школы<\/summary>/);
  assert.match(html, /data-spell-library-level="all"/);
  assert.match(html, /data-spell-library-school="all"/);
  assert.match(html, /<p class="library-count" role="status">Найдено (\d+) из \1<\/p>/);
  assert.match(libraryHtml(aurelia, { selectedLevel: "0" }), /<summary>Заговоры<\/summary>/);
  assert.match(libraryHtml(aurelia, { selectedLevel: "1" }), /<summary>1 круг<\/summary>/);
  const empty = libraryHtml(aurelia, { searchQuery: "яяяяяя" });
  assert.match(empty, /Найдено 0 из \d+/);
  assert.match(empty, /По этим условиям ничего не найдено\. Измените запрос или фильтры\./);
  assert.doesNotMatch(empty, /Нет заклинаний для выбранного уровня/);
});

test("every infusion card carries an emblem and the known items have distinct ones", () => {
  const html = renderInfusionsPanel(structuredClone(edvin));
  const cards = html.split('<article class="artificer-infusion"').slice(1);
  assert.equal(cards.length, 5);
  const paths = cards.map((card) => {
    const match = card.match(/<svg class="infusion-emblem"[\s\S]*?<path d="([^"]+)"/);
    assert.ok(match, "missing emblem");
    return match[1];
  });
  assert.equal(new Set(paths).size, 5);
});

test("styles: circle links, library filters and infusion emblems", () => {
  const css = readFileSync("styles/sara-ux-v12.css", "utf8");
  const rule = (selector) => {
    const start = css.indexOf(`${PREFIX} ${selector} {`);
    assert.ok(start >= 0, `missing rule: ${selector}`);
    return css.slice(start).match(/\{([^}]*)\}/)[1];
  };
  assert.match(rule('#spellsPanel .panel-section[id^="magic-"]'), /scroll-margin-top: calc\(var\(--sx-v12-head\) \+ 12px\);/);
  assert.match(rule(".magic-circles"), /flex-wrap: wrap;/);
  const link = rule(".magic-circles a");
  assert.match(link, /min-width: 44px;/);
  assert.match(link, /min-height: 44px;/);
  assert.match(rule(".library-filter summary"), /min-height: 44px;/);
  assert.match(rule(".library-filter[open] summary::after"), /transform: rotate\(180deg\);/);
  assert.match(rule(".library-count"), /color: var\(--sx-muted\);/);
  assert.match(rule(".artificer-infusion"), /grid-template-columns: 40px minmax\(0, 1fr\);/);
  assert.match(rule(".artificer-infusion > :not(.infusion-emblem)"), /grid-column: 2;/);
  assert.match(rule(".infusion-emblem"), /color: var\(--sx-accent\);/);
});
