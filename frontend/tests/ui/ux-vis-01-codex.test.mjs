import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const PFX6 = "body.sara-ux.sara-ux.sara-ux.sara-ux.sara-ux.sara-ux.sx-v11.sx-v12";
const html = fs.readFileSync("index.html", "utf8");
const cssRaw = fs.readFileSync("styles/sara-ux-codex.css", "utf8");
const css = cssRaw.replace(/\/\*[\s\S]*?\*\//g, "");
const links = [...html.matchAll(/<link rel="stylesheet" href="\.\/styles\/([^"]+)">/g)].map((match) => match[1]);

test("UX-VIS-01: icon overrides do not touch the verbatim ICON_PATHS contract", async () => {
  const { ICON_PATHS, ICON_NAMES, ICON_OVERRIDES, icon } = await import("../../scripts/render/icons.js");
  assert.equal(ICON_NAMES.length, 24);
  assert.deepEqual(Object.keys(ICON_OVERRIDES).sort(), ["bag", "d20", "heart", "scroll", "shield", "swords"]);
  assert.ok(Object.isFrozen(ICON_OVERRIDES));
  for (const name of Object.keys(ICON_OVERRIDES)) {
    assert.ok(ICON_NAMES.includes(name), name);
    const svg = icon(name);
    assert.ok(svg.includes(ICON_OVERRIDES[name]), name);
    assert.ok(!svg.includes(ICON_PATHS[name]), name);
    assert.match(svg, /^<svg class="i i--md" viewBox="0 0 24 24" aria-hidden="true" focusable="false">/);
  }
  for (const name of ["swords", "shield", "scroll"]) {
    assert.match(icon(name), /<g transform="scale\(\.046875\)" fill="currentColor" stroke="none">/);
  }
  const untouched = ICON_NAMES.filter((name) => !(name in ICON_OVERRIDES));
  assert.equal(untouched.length, 18);
  for (const name of untouched) assert.ok(icon(name).includes(ICON_PATHS[name]), name);
  assert.ok(icon("moon").includes(ICON_PATHS.moon));
  assert.throws(() => icon("unknown"), /Unknown icon/);
});

test("UX-VIS-01: codex stylesheet sits right before sara-ux-grimoire.css and sara-ux-v12.css and the last three links stay in order", () => {
  assert.equal(links.filter((name) => name === "sara-ux-codex.css").length, 1);
  const index = links.indexOf("sara-ux-codex.css");
  assert.equal(links[index - 1], "sara-ux-v11-tabs.css");
  assert.equal(links[index + 1], "sara-ux-grimoire.css");
  assert.equal(links[index + 2], "sara-ux-v12.css");
  assert.deepEqual(links.slice(-3), ["sara-ux-v12.css", "sara-ux-rest.css", "sara-ux-responsive.css"]);
});

test("UX-VIS-01: codex stylesheet is flat (no gradients, shadows on text, important or hex colours)", () => {
  assert.ok(css.length > 500);
  assert.doesNotMatch(css, /gradient\(/);
  assert.doesNotMatch(css, /!important/);
  assert.doesNotMatch(css, /:\s*[^;{}]*#[0-9a-fA-F]{3,8}\b/);
  for (const match of css.matchAll(/text-shadow\s*:\s*([^;}]+)/g)) assert.equal(match[1].trim(), "none");
  assert.doesNotMatch(css, /::before|::after/);
});

test("UX-VIS-01: codex selectors carry the raised sara-ux prefix", () => {
  const selectors = [];
  const stripped = css.replace(/@media[^{]+\{/g, "");
  for (const match of stripped.matchAll(/([^{}]+)\{[^{}]*\}/g)) {
    for (const part of match[1].split(",")) selectors.push(part.trim());
  }
  assert.ok(selectors.length > 40);
  const allowed = [
    PFX6,
    ":root",
    '.page[data-shell="sheet"]:not([data-sara-theme])',
    'body:has(.page[data-shell="sheet"]:not([data-sara-theme]))',
  ];
  for (const selector of selectors) {
    assert.ok(allowed.some((prefix) => selector === prefix || selector.startsWith(`${prefix} `)), selector);
  }
});

test("UX-VIS-01: spell cards use the technique-card look", () => {
  for (const selector of [`${PFX6} .spell-card`, `${PFX6} #spellsPanel .spell-card`]) {
    assert.ok(css.includes(selector), selector);
  }
  assert.match(css, /\.spell-card,\s*[\s\S]*?#spellsPanel \.spell-card\s*\{[^}]*flex-direction:\s*row;[^}]*border-radius:\s*14px;/);
  assert.match(css, /#spellsPanel \.spell-card \*\s*\{[^}]*background-image:\s*none;[^}]*box-shadow:\s*none;/);
});

test("UX-VIS-01: every tab has an svg icon, the glyph placeholders are gone and the rest-menu moon is untouched", () => {
  const tabs = [...html.matchAll(/data-tab="([^"]+)"[\s\S]*?<span class="tab-btn__icon" aria-hidden="true">([\s\S]*?)<\/span>\s*<span class="tab-btn__label">/g)];
  assert.deepEqual(tabs.map((match) => match[1]), ["profile", "sheet", "melee", "techniques", "spells", "inventory", "lore", "spell-library", "technique-book", "infusions"]);
  for (const [, name, inner] of tabs) {
    assert.match(inner, /<svg /, name);
    assert.doesNotMatch(inner, /[✦✧]/u, name);
  }
  assert.match(html, /<svg class="i i--md" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M20 14\.5A8 8 0 1 1 9\.5 4a6\.5 6\.5 0 0 0 10\.5 10\.5z"\/><\/svg>/);
});
