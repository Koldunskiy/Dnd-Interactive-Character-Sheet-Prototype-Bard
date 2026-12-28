import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { character as aurelia } from "../../data/character.js";
import { edvin } from "../../data/edvin.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import { renderHeroSections } from "../../scripts/hero-sections.js";
import { renderSpells } from "../../scripts/render/render-spells.js";

const read = (path) => readFileSync(path, "utf8");
const PREFIX = "body.sara-ux.sara-ux.sara-ux.sx-v11.sx-v12";

test("the character picker asks to choose a character and has an own tab title", () => {
  assert.match(read("index.html"), /<h2 id="characterPickerTitle">Выберите персонажа<\/h2>/);
  const app = read("scripts/app.js");
  assert.match(app, /picker\.hidden = false;\s*document\.title = "Выбор персонажа — D&D";\s*status\.textContent = message;/);
  assert.match(app, /showPicker\(\);/);
  assert.doesNotMatch(app, /showPicker\("Выберите персонажа\."\)/);
  assert.match(app, /Выберите персонажа вручную/);
});

test("hero sections use the renamed headings", () => {
  const html = renderHeroSections({
    characterId: "aurelia",
    openKeys: new Set(["pin"]),
    entries: [{ id: "f1", name: "Умение", tag: "Класс", text: "Текст", source: "class", level: 1 }],
    pins: ["f1"],
    defaultPins: ["f1"],
    path: { level: 1, percent: 5, nextAsi: 4, rows: [] },
    about: { fields: [], race: null, background: null, passives: [] },
    aboutPreview: "",
    loreSections: [],
  });
  assert.match(html, /<b>Ключевые умения<\/b>/);
  assert.match(html, /<summary class="hero-link">Настроить умения<\/summary>/);
  assert.match(html, /<b>История<\/b>/);
  assert.doesNotMatch(html, /Визитные умения|визитные умения|\(«Лор»\)/);
});

test("spell counts read without the Overview and Choice prefixes", () => {
  for (const character of [aurelia, edvin]) {
    const derived = getDerivedStats(character);
    const root = { innerHTML: "" };
    renderSpells(root, structuredClone(character), derived);
    assert.doesNotMatch(root.innerHTML, /Обзор:|Выбор:/);
    assert.match(root.innerHTML, /\d+ заговоров · \d+ уровневых · \d+ расовых/);
    assert.match(root.innerHTML, /\d+\/\d+ классовых заговоров · \d+\/\d+ известных заклинаний/);
    assert.doesNotMatch(root.innerHTML, /Подготовлено[^<]*; свободно/);
    if (derived.preparedLimit != null) {
      assert.match(root.innerHTML, /Подготовлено \d+ из \d+, свободно \d+\./);
    }
  }
});

test("styles: the rest button is labelled on wide screens and stays a 44 px circle below", () => {
  const rest = read("styles/sara-ux-rest.css");
  assert.match(rest, /\.page \.rest-menu__summary \{[^}]*width: 44px;[^}]*border-radius: 50%;/);
  assert.doesNotMatch(rest, /@media/);
  const css = read("styles/sara-ux-responsive.css");
  const wide = css.match(/@media \(min-width: 700px\) and \(min-height: 501px\) \{([\s\S]*?)\n\}/);
  assert.ok(wide, "missing wide block");
  assert.ok(wide[1].includes(`${PREFIX} .page .rest-menu__summary {`));
  assert.match(wide[1], /\.rest-menu__summary \{[^}]*width: auto;[^}]*padding: 0 16px;[^}]*border-radius: 22px;/);
  assert.match(wide[1], /\.rest-menu__summary::after \{[^}]*content: "Отдых";/);
});

test("styles: mouse hover for hero sections, links and sheet segments", () => {
  const css = read("styles/sara-ux-responsive.css");
  const media = css.match(/@media \(min-width: 700px\) and \(pointer: fine\) and \(hover: hover\) \{([\s\S]*?)\n\}/);
  assert.ok(media, "missing fine-pointer block");
  for (const selector of [".hero-sec__head:hover", ".hero-pinrow > summary:hover", ".sheet-seg__btn:not(.is-on):hover"]) {
    assert.ok(media[1].includes(`${PREFIX} ${selector}`), selector);
  }
  assert.match(media[1], /\.hero-link:hover \{[^}]*color: var\(--sx-accent2\);/);
  assert.match(media[1], /background: var\(--sx-card2\);/);
});

test("styles: sheet tab empty states", () => {
  const css = read("styles/sara-ux-sheet-tab.css");
  assert.match(css, /\.sheet-ability-grid:not\(:has\(\.sheet-ability-card:not\(\[hidden\]\)\)\)::before \{[^}]*content: "Нет совпадений\. Попробуйте другое название\.";[^}]*grid-column: 1 \/ -1;/);
  assert.match(css, /\.sheet-ability-card:not\(:has\(\.sheet-ability-skills\)\)::after \{[^}]*content: "Нет связанных навыков";/);
});
