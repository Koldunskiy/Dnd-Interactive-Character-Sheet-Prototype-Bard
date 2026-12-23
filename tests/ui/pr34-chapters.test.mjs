import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";

const read = (path) => {
  assert.ok(existsSync(path), `missing file: ${path}`);
  return readFileSync(path, "utf8").replace(/\r\n/g, "\n");
};
const PREFIX = "body.sara-ux.sara-ux.sara-ux.sx-v11.sx-v12";
const CHAPTERS = [
  ["sheet", "Лист персонажа", "sheet"],
  ["melee", "Бой", "melee"],
  ["techniques", "Техники", "techniques"],
  ["spells", "Магия", "spells"],
  ["inventory", "Вещи", "inventory"],
  ["lore", "История и заметки", "lore"],
  ["spell-library", "Книга заклинаний", "library"],
  ["infusions", "Инфузии", "infusions"],
];

test("every chapter panel starts with a banner header and the hero panel has none", () => {
  const html = read("index.html");
  for (const [panel, title] of CHAPTERS) {
    assert.ok(
      html.includes(`<article class="tab-panel card section" data-panel="${panel}">\n            <header class="chapter" data-chapter="${panel}"><h2>${title}</h2></header>`),
      `banner for ${panel}`,
    );
  }
  assert.equal((html.match(/class="chapter"/g) ?? []).length, CHAPTERS.length);
  assert.doesNotMatch(html, /data-panel="profile">\s*<header class="chapter"/);
});

test("the chapter stylesheet is linked after v12 and before the rest and responsive layers", () => {
  const html = read("index.html");
  const links = [...html.matchAll(/href="\.\/styles\/([^"]+\.css)"/g)].map((match) => match[1]);
  const at = (name) => links.indexOf(name);
  assert.ok(at("sara-ux-chapters.css") > at("sara-ux-v12.css"));
  assert.ok(at("sara-ux-chapters.css") < at("sara-ux-rest.css"));
  assert.ok(at("sara-ux-rest.css") < at("sara-ux-responsive.css"));
  assert.ok(existsSync("styles/sara-ux-chapters.css"));
});

test("styles: each banner uses its own illustration and the image files exist", () => {
  const css = read("styles/sara-ux-chapters.css");
  for (const [panel, , file] of CHAPTERS) {
    assert.ok(
      css.includes(`${PREFIX} .chapter[data-chapter="${panel}"] {\n  --chapter-image: url("../assets/chapters/${file}.webp");\n}`),
      `image for ${panel}`,
    );
    assert.ok(statSync(`assets/chapters/${file}.webp`).size > 0, `file ${file}`);
  }
  assert.doesNotMatch(css, /realm\.webp/);
});

test("styles: the banner is hidden by default and sticks with its bottom strip", () => {
  const css = read("styles/sara-ux-chapters.css");
  assert.match(css, /^\.chapter \{\n  display: none;\n\}/m);
  const rule = (selector) => {
    const start = css.indexOf(`${selector} {`);
    assert.ok(start >= 0, `missing rule: ${selector}`);
    return css.slice(start).match(/\{([^}]*)\}/)[1];
  };
  const banner = rule(`${PREFIX} .tab-panel > .chapter`);
  assert.match(banner, /position: sticky;/);
  assert.match(banner, /top: calc\(var\(--chapter-strip\) - var\(--chapter-h\)\);/);
  assert.match(banner, /height: var\(--chapter-h\);/);
  assert.match(banner, /overflow: hidden;/);
  assert.match(banner, /align-items: flex-end;/);
  assert.match(banner, /border-radius: var\(--sx-radius-md\);/);
  assert.match(rule(`${PREFIX} .tab-panel:not([data-panel="profile"])`), /--sx-head-h: var\(--chapter-strip\);/);
  assert.match(css, /@media \(min-width: 700px\) and \(min-height: 501px\) \{\n  [^\n]+ \{\n    --chapter-h: 136px;\n    --chapter-strip: 56px;/);
  assert.match(css, /@media \(orientation: landscape\) and \(max-height: 500px\) \{\n  [^\n]+ \{\n    --chapter-h: 48px;\n    --chapter-strip: 48px;/);
});

test("styles: panel headings that repeat the banner title are hidden", () => {
  const css = read("styles/sara-ux-chapters.css");
  for (const selector of [
    "#sheetPanel .sara-profile-heading-text > h2",
    "#techniquesPanel .sara-tab-heading > h2",
    "#spellsPanel .sara-tab-heading > h2",
    "#spellLibraryPanel .sara-tab-heading > h2",
    "#inventoryPanel .sara-tab-heading > h2",
    "#lorePanel h2.sara-tab-heading",
  ]) {
    assert.ok(css.includes(`${PREFIX} ${selector}`), selector);
  }
  assert.match(css, /#lorePanel h2\.sara-tab-heading \{\n  display: none;\n\}/);
});

test("styles: chapter sheet follows the V12 hygiene rules", () => {
  const css = read("styles/sara-ux-chapters.css");
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|rgba?\(|!important/);
  for (const match of css.matchAll(/font-size:\s*([^;]+);/g)) {
    const px = match[1].trim().match(/^(\d+(?:\.\d+)?)px$/);
    assert.ok(px && Number(px[1]) >= 12, `font-size ${match[1]}`);
  }
  for (const match of css.matchAll(/border-radius:\s*([^;]+);/g)) {
    const value = match[1].trim();
    assert.ok(value.startsWith("var(--") || value === "50%" || value === "0", value);
  }
  for (const line of css.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed.includes("{") || trimmed.startsWith("@") || trimmed.startsWith("/*")) continue;
    assert.ok(trimmed.startsWith(PREFIX) || trimmed.startsWith(".chapter {"), `selector escaped the scope: ${trimmed}`);
  }
});

test("the web build copies every chapter illustration", () => {
  const source = read("tools/prepare-web.mjs");
  for (const [, , file] of CHAPTERS) {
    assert.ok(source.includes(`"assets/chapters/${file}.webp"`), file);
  }
  assert.ok(source.includes('"assets/relics.webp"'));
  assert.doesNotMatch(source, /realm\.webp/);
});
