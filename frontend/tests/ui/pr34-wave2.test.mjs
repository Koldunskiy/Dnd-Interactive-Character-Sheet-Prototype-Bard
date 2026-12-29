import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseRuleBlocks } from "../helpers/css-blocks.mjs";

const MODULE = "../../scripts/render/character-choice.js";
const PFX = "body.sara-ux.sara-ux.sara-ux.sx-v11.sx-v12";
const CODEX_REST = "body.sara-ux.sara-ux.sara-ux.sara-ux.sara-ux.sara-ux.sx-v11.sx-v12 .rest-menu__summary";
const read = (path) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

function specificity(selector) {
  const text = selector.trim();
  const ids = (text.match(/#[\w-]+/g) ?? []).length;
  const classes = (text.match(/\.[\w-]+|\[[^\]]+\]/g) ?? []).length;
  const elements = (text.match(/(?:^|[\s>+~])[a-z][\w-]*/gi) ?? []).length;
  return [ids, classes, elements];
}
function atLeast(a, b) {
  for (let i = 0; i < 3; i += 1) if (a[i] !== b[i]) return a[i] > b[i];
  return true;
}

test("PR34-W2 rest label: the wide-screen rule is not outranked by the codex 44 px rule", () => {
  const codex = parseRuleBlocks(strip(read("styles/sara-ux-codex.css")));
  const codexRule = codex.find(({ prelude }) => prelude.split(",").map((s) => s.trim()).includes(CODEX_REST));
  assert.ok(codexRule, "codex rest rule moved");
  assert.match(codexRule.body, /width:\s*44px/);

  const wide = parseRuleBlocks(strip(read("styles/sara-ux-responsive.css")))
    .find(({ prelude }) => prelude === "@media (min-width: 700px) and (min-height: 501px)");
  assert.ok(wide, "wide block is missing");
  const selector = `${PFX} .page .topbar .rest-menu .rest-menu__summary`;
  const rule = parseRuleBlocks(wide.body).find(({ prelude }) => prelude.split(",").map((s) => s.trim()).includes(selector));
  assert.ok(rule, "boosted rest rule is missing in the wide block");
  assert.match(rule.body, /width:\s*auto;/);
  assert.match(rule.body, /border-radius:\s*22px;/);
  assert.ok(atLeast(specificity(selector), specificity(CODEX_REST)), "rule must not be outranked by codex");

  const links = [...read("index.html").matchAll(/href="\.\/styles\/([^"]+\.css)"/g)].map((m) => m[1]);
  assert.ok(links.indexOf("sara-ux-codex.css") >= 0);
  assert.ok(links.indexOf("sara-ux-codex.css") < links.indexOf("sara-ux-responsive.css"));
});

class FakeNode {
  constructor(tagName) {
    this.tagName = String(tagName).toUpperCase();
    this.children = [];
    this.dataset = {};
    this.style = {};
    this.attributes = new Map();
    this.listeners = new Map();
    this.className = "";
    this.textContent = "";
    this.innerHTML = "";
    this.hidden = false;
  }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = [...nodes]; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  addEventListener(type, listener) { this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]); }
}
const all = (node) => [node, ...node.children.flatMap(all)];
const byClass = (root, name) => all(root).filter((node) => String(node.className).split(" ").includes(name));
function define(name, value) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
function install() {
  const previous = {
    document: Object.getOwnPropertyDescriptor(globalThis, "document"),
    localStorage: Object.getOwnPropertyDescriptor(globalThis, "localStorage"),
  };
  define("document", { createElement: (tag) => new FakeNode(tag) });
  define("localStorage", { getItem: () => null, setItem() {} });
  return () => {
    for (const name of ["document", "localStorage"]) {
      if (previous[name]) Object.defineProperty(globalThis, name, previous[name]);
      else delete globalThis[name];
    }
  };
}

test("PR34-W2 picker: every card carries a four-corner frame and a hero emblem inside the open button", async () => {
  const { renderCharacterChoice } = await import(MODULE);
  const restore = install();
  try {
    const make = (id) => renderCharacterChoice(
      { id, title: "Герой", subtitle: "Класс" },
      { level: 5, reducedMotion: false, loadPortrait: async () => null },
    );
    const card = make("sara-velaris");
    const [open] = byClass(card, "character-picker__button");
    const [frame] = byClass(open, "choice-frame");
    assert.ok(frame, "frame is inside the open button");
    assert.equal(frame.getAttribute("aria-hidden"), "true");
    assert.equal((frame.innerHTML.match(/<svg/g) ?? []).length, 4);
    const emblemOf = (id) => byClass(byClass(make(id), "character-picker__button")[0], "choice-emblem")[0].innerHTML;
    const known = ["aurelia", "sara-velaris", "edvin-kholt"].map(emblemOf);
    assert.equal(new Set(known).size, 3);
    assert.notEqual(emblemOf("unknown-hero"), known[0]);
    assert.match(emblemOf("unknown-hero"), /<svg/);
    assert.equal(byClass(open, "choice-emblem")[0].getAttribute("aria-hidden"), "true");
  } finally {
    restore();
  }
});

test("PR34-W2 picker styles: framed cards use theme tokens and keep the portrait rules", () => {
  const css = read("styles/characters.css");
  const start = css.indexOf("/* PR34-PICKER-V:");
  assert.ok(start >= 0, "picker block is missing");
  const block = css.slice(start);
  for (const selector of [
    ".character-picker__card .character-picker__button .choice-frame",
    ".character-picker__card .character-picker__button .choice-emblem",
    ".character-picker__card .character-picker__button .choice-level",
    ".choice-open::after",
  ]) assert.ok(block.includes(`${selector} {`), selector);
  assert.match(block, /\.choice-level \{[^}]*clip-path:/);
  assert.match(block, /@media \(max-width: 699px\) \{[\s\S]*grid-template-columns: minmax\(0, 38%\) minmax\(0, 1fr\);/);
  assert.match(block, /var\(--accent\)/);
  assert.doesNotMatch(css, /realm\.webp/);
  assert.doesNotMatch(block, /url\("\.\.\/assets/);
  assert.doesNotMatch(block, /[:(,]\s*#[0-9a-fA-F]{3,8}\b/);
  assert.ok(css.indexOf(".character-picker__button .choice-art {") < start, "original portrait rule stays first");
});

test("PR34-W2 lore empty state: themed icon, hidden on phones", () => {
  const css = read("styles/sara-ux-v12.css");
  const start = css.indexOf("/* PR34-LORE-E:");
  assert.ok(start >= 0, "lore block is missing");
  const block = css.slice(start);
  assert.ok(block.includes(`${PFX} #lorePanel .lore-notes-empty::before {`));
  assert.match(block, /::before \{[^}]*background: var\(--sx-accent\);[^}]*mask:/);
  assert.match(block, /@media \(max-width: 699px\) \{[\s\S]*#lorePanel \.lore-notes-empty::before \{\s*display: none;/);
  assert.doesNotMatch(block, /!important|realm\.webp|%23[0-9a-fA-F]{3,6}/);
});

test("PR34-W2 picker: the art comes before the emblem and both follow the frame", async () => {
  const { renderCharacterChoice } = await import(MODULE);
  const restore = install();
  try {
    const card = renderCharacterChoice(
      { id: "aurelia", title: "Аурелия", subtitle: "Бард" },
      { level: 5, reducedMotion: false, loadPortrait: async () => null },
    );
    const [open] = byClass(card, "character-picker__button");
    assert.deepEqual(open.children.slice(0, 3).map((node) => node.className), ["choice-frame", "choice-art", "choice-emblem"]);
    assert.equal(open.children.at(-1).className, "choice-open");
  } finally {
    restore();
  }
});

test("PR34-W2 picker styles: the card list is one column on phones and the 38/62 split lives inside the card", () => {
  const css = read("styles/characters.css");
  const start = css.indexOf("/* PR34-PICKER-V:");
  assert.ok(start >= 0, "picker block is missing");
  const blocks = parseRuleBlocks(strip(css.slice(start)));
  const desktop = blocks.find(({ prelude }) => prelude === ".character-picker .character-picker__choices");
  assert.ok(desktop, "desktop list rule is missing");
  assert.match(desktop.body, /grid-template-columns:\s*repeat\(3, minmax\(0, 1fr\)\);/);
  const media = blocks.find(({ prelude }) => prelude === "@media (max-width: 699px)");
  assert.ok(media, "phone block is missing");
  const rules = parseRuleBlocks(media.body);
  const list = rules.find(({ prelude }) => prelude === ".character-picker .character-picker__choices");
  assert.ok(list, "phone list rule is missing");
  assert.match(list.body, /grid-template-columns:\s*minmax\(0, 1fr\);/);
  const split = rules.filter(({ body }) => /grid-template-columns:\s*minmax\(0, 38%\) minmax\(0, 1fr\)/.test(body));
  assert.equal(split.length, 1);
  assert.equal(split[0].prelude, ".character-picker__card .character-picker__button");
});
test("PR34-W2 picker: the four frame corners are one shape placed and mirrored by CSS", async () => {
  const { renderCharacterChoice } = await import(MODULE);
  const restore = install();
  try {
    const card = renderCharacterChoice(
      { id: "aurelia", title: "Аурелия", subtitle: "Бард" },
      { level: 5, reducedMotion: false, loadPortrait: async () => null },
    );
    const [frame] = byClass(card, "choice-frame");
    const corners = frame.innerHTML.match(/<svg[^>]*>.*?<\/svg>/g) ?? [];
    assert.equal(corners.length, 4);
    assert.equal(new Set(corners).size, 1);
    assert.doesNotMatch(frame.innerHTML, /choice-frame__corner/);
  } finally {
    restore();
  }
  const css = read("styles/characters.css");
  const block = css.slice(css.indexOf("/* PR34-PICKER-V:"));
  assert.match(block, /\.choice-frame svg:nth-child\(1\) \{ top: -1px; left: -1px; \}/);
  assert.match(block, /\.choice-frame svg:nth-child\(2\) \{ top: -1px; right: -1px; transform: scaleX\(-1\); \}/);
  assert.match(block, /\.choice-frame svg:nth-child\(3\) \{ right: -1px; bottom: -1px; transform: scale\(-1\); \}/);
  assert.match(block, /\.choice-frame svg:nth-child\(4\) \{ bottom: -1px; left: -1px; transform: scaleY\(-1\); \}/);
});

test("PR34-W2 picker styles: on phones the portrait spans the first column and the text sits in the second", () => {
  const css = read("styles/characters.css");
  const start = css.indexOf("/* PR34-PICKER-V:");
  assert.ok(start >= 0, "picker block is missing");
  const media = parseRuleBlocks(strip(css.slice(start))).find(({ prelude }) => prelude === "@media (max-width: 699px)");
  assert.ok(media, "phone block is missing");
  const rules = parseRuleBlocks(media.body);
  const art = rules.find(({ prelude }) => prelude === ".character-picker__card .character-picker__button .choice-art");
  assert.ok(art, "phone art rule is missing");
  assert.match(art.body, /grid-column:\s*1;/);
  assert.match(art.body, /grid-row:\s*1 \/ span 4;/);
  const rest = rules.find(({ prelude }) => prelude.includes("> :not(.choice-art)"));
  assert.ok(rest, "phone text column rule is missing");
  assert.match(rest.body, /grid-column:\s*2;/);
});

test("PR34-W2 picker styles: the level ribbon and the photo button sit in opposite top corners", () => {
  const css = read("styles/characters.css");
  const start = css.indexOf("/* PR34-PICKER-V:");
  assert.ok(start >= 0, "picker block is missing");
  const blocks = parseRuleBlocks(strip(css.slice(start)));
  const level = blocks.find(({ prelude }) => prelude === ".character-picker__card .character-picker__button .choice-level");
  assert.ok(level, "level rule is missing");
  assert.match(level.body, /left:\s*16px;/);
  assert.doesNotMatch(level.body, /right:/);
  const upload = blocks.find(({ prelude }) => prelude === ".character-picker__card .choice-upload");
  assert.ok(upload, "upload rule is missing");
  assert.match(upload.body, /right:\s*14px;/);
  assert.doesNotMatch(upload.body, /left:/);
});