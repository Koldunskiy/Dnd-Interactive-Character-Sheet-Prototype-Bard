import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { character as aurelia } from "../../data/character.js";
import { edvin } from "../../data/edvin.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import * as spellModule from "../../scripts/render/render-spells.js";
import { renderSpellLibrary } from "../../scripts/render/render-spell-library.js";

const PREFIX = "body.sara-ux.sara-ux.sara-ux.sx-v11.sx-v12";
const ICON = /<span class="relic-icon" style="--relic-x:\d;--relic-y:\d" aria-hidden="true"><\/span>/g;

function spellsHtml(character) {
  const root = { innerHTML: "" };
  spellModule.renderSpells(root, structuredClone(character), getDerivedStats(character));
  return root.innerHTML;
}

function libraryHtml(character) {
  const copy = structuredClone(character);
  const root = { innerHTML: "" };
  renderSpellLibrary(root, copy, getDerivedStats(copy));
  return root.innerHTML;
}

test("spell icon coordinates follow the school and the special-case spells", () => {
  assert.equal(typeof spellModule.renderSpellIcon, "function");
  const cases = [
    [{ id: "x", school: "Вызов" }, [0, 2]],
    [{ id: "x", school: "Очарование" }, [3, 2]],
    [{ id: "x", school: "Иллюзия" }, [2, 2]],
    [{ id: "x", school: "Воплощение" }, [0, 3]],
    [{ id: "x", school: "Преобразование" }, [1, 3]],
    [{ id: "x", school: "Ограждение" }, [3, 3]],
    [{ id: "x", school: "Некромантия" }, [1, 2]],
    [{ id: "x", school: "Прорицание" }, [3, 1]],
    [{ id: "x", school: "неизвестная" }, [2, 2]],
    [{ id: "vicious-mockery", school: "Очарование" }, [1, 2]],
    [{ id: "shocking-grasp", school: "Воплощение" }, [2, 3]],
    [{ id: "cure-wounds", school: "Воплощение" }, [1, 3]],
    [{ id: "fire-bolt", school: "Воплощение" }, [0, 3]],
  ];
  for (const [spell, [x, y]] of cases) {
    assert.equal(
      spellModule.renderSpellIcon(spell),
      `<span class="relic-icon" style="--relic-x:${x};--relic-y:${y}" aria-hidden="true"></span>`,
      `${spell.id} / ${spell.school}`,
    );
  }
});

test("every spell card on the Magic tab and in the library has an icon", () => {
  for (const character of [aurelia, edvin]) {
    const magic = spellsHtml(character);
    const magicCards = (magic.match(/<article class="spell-card /g) ?? []).length;
    assert.ok(magicCards > 0);
    assert.equal((magic.match(ICON) ?? []).length, magicCards);
    const library = libraryHtml(character);
    const libraryCards = (library.match(/<article class="spell-card spell-card--library /g) ?? []).length;
    assert.ok(libraryCards > 0);
    assert.equal((library.match(ICON) ?? []).length, libraryCards);
  }
});

test("the relics sprite ships with the app", () => {
  assert.equal(existsSync("assets/relics.webp"), true);
  assert.ok(statSync("assets/relics.webp").size > 0);
  assert.ok(readFileSync("tools/prepare-web.mjs", "utf8").includes('"assets/relics.webp"'));
});

test("styles: sprite icons for spells and inventory items", () => {
  const css = readFileSync("styles/sara-ux-v12.css", "utf8");
  const rule = (selector) => {
    const start = css.indexOf(`${PREFIX} ${selector} {`);
    assert.ok(start >= 0, `missing rule: ${selector}`);
    return css.slice(start).match(/\{([^}]*)\}/)[1];
  };
  assert.match(rule(".relic-icon"), /url\("\.\.\/assets\/relics\.webp"\)/);
  assert.match(rule(".relic-icon"), /400% 400%/);
  assert.match(rule("#inventoryPanel .inventory-item-toggle::before"), /url\("\.\.\/assets\/relics\.webp"\)/);
  assert.match(rule("#inventoryPanel .inventory-item-toggle"), /display: grid;/);
  assert.match(rule(":is(#spellsPanel, #spellLibraryPanel) .spell-card .relic-icon"), /position: absolute;/);
  assert.match(rule(":is(#spellsPanel, #spellLibraryPanel) .spell-card .spell-card-header"), /padding-left: 68px;/);
  assert.match(rule('#inventoryPanel .item[data-inventory-category="weapon"]'), /--relic-x: 0;\s*--relic-y: 0;/);
  assert.match(rule('#inventoryPanel .item[data-inventory-category="consumable"]'), /--relic-x: 3;\s*--relic-y: 0;/);
  assert.match(rule('#inventoryPanel .item[data-item-id*="boots"]'), /--relic-x: 1;\s*--relic-y: 1;/);
  assert.match(rule('#inventoryPanel .item[data-item-id="shield"]'), /--relic-x: 3;\s*--relic-y: 3;/);
});
