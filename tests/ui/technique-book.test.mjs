import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";

import { sara } from "../../data/sara.js";
import { character as aurelia } from "../../data/character.js";
import { MONK_TECHNIQUES } from "../../data/monk-techniques.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import { CHARACTER_DESCRIPTORS, validateDescriptor } from "../../scripts/characters.js";
import * as tech from "../../scripts/render/render-techniques.js";

const read = (path) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const PFX = "body.sara-ux.sara-ux.sara-ux.sx-v11.sx-v12";
const entry = (id) => MONK_TECHNIQUES.find((item) => item.id === id);

test("TECH-BOOK: Sara gets the Book tab after Lore and the other heroes do not", () => {
  assert.deepEqual(CHARACTER_DESCRIPTORS["sara-velaris"].tabs.slice(-2), ["lore", "technique-book"]);
  assert.ok(!CHARACTER_DESCRIPTORS.aurelia.tabs.includes("technique-book"));
  assert.ok(!CHARACTER_DESCRIPTORS["edvin-kholt"].tabs.includes("technique-book"));
  const descriptor = CHARACTER_DESCRIPTORS["sara-velaris"];
  assert.deepEqual(validateDescriptor(descriptor), []);
  const withoutBook = { ...descriptor, tabs: descriptor.tabs.filter((tab) => tab !== "technique-book") };
  assert.match(validateDescriptor(withoutBook).join(" "), /requires tab technique-book/);
  const withoutTechniques = { ...descriptor, tabs: descriptor.tabs.filter((tab) => tab !== "techniques") };
  assert.match(validateDescriptor(withoutTechniques).join(" "), /requires tab techniques/);
});

test("TECH-BOOK: index.html has one Book button and one Book panel with the chapter banner", () => {
  const html = read("index.html");
  assert.equal(html.match(/data-tab="technique-book"/g)?.length, 1);
  assert.equal(html.match(/data-panel="technique-book"/g)?.length, 1);
  assert.equal(html.match(/id="techniqueBookPanel"/g)?.length, 1);
  assert.match(html, /data-tab="technique-book"\s+type="button"\s+aria-label="Книга техник"\s+data-tooltip="Книга техник"/);
  assert.match(html, /data-tab="technique-book"[\s\S]*?<span class="tab-btn__label">Книга<\/span>/);
  const order = [...html.matchAll(/data-tab="([^"]+)"/g)].map((match) => match[1]);
  assert.ok(order.indexOf("technique-book") > order.indexOf("spell-library"));
  assert.ok(order.indexOf("technique-book") < order.indexOf("infusions"));
  assert.ok(html.includes(
    '<article class="tab-panel card section" data-panel="technique-book">\n            <header class="chapter" data-chapter="technique-book"><h2>Книга техник</h2></header>\n            <div id="techniqueBookPanel"></div>\n          </article>',
  ));
});

test("TECH-BOOK: the chapter art is wired in styles and the web build", () => {
  const css = read("styles/sara-ux-v12.css");
  assert.ok(css.includes(`${PFX} .chapter[data-chapter="technique-book"] {\n  --chapter-image: url("../assets/chapters/technique-book.webp");\n}`));
  assert.ok(css.includes(`${PFX} .topbar[data-chapter="technique-book"] { --mast-art: url("../assets/chapters/technique-book.webp"); }`));
  assert.ok(css.includes(`${PFX} #techniqueBookPanel .sara-tab-heading > h2,`));
  assert.ok(existsSync("assets/chapters/technique-book.webp"));
  assert.ok(statSync("assets/chapters/technique-book.webp").size > 0);
  assert.ok(read("tools/prepare-web.mjs").includes('"assets/chapters/technique-book.webp"'));
});

test("TECH-BOOK: card styles live in the V12 sheet and use the spell-card geometry", () => {
  const css = read("styles/sara-ux-v12.css");
  const block = (selector) => {
    const start = css.indexOf(`${PFX} ${selector} {`);
    assert.ok(start >= 0, `missing rule: ${selector}`);
    return css.slice(start).match(/\{([^}]*)\}/)[1];
  };
  assert.match(block(".tx-card"), /position: relative;/);
  assert.match(block(".tx-card"), /padding: 12px 12px 12px 72px;/);
  assert.match(block(".tx-card"), /border-radius: var\(--sx-radius-lg\);/);
  assert.match(block(".tx-card__icon"), /position: absolute;/);
  assert.match(block(".tx-card__icon"), /width: 48px;/);
  assert.match(block(".tx-card__foot > button:not(.tx-card__toggle)"), /min-height: 44px;/);
  assert.match(block(".tx-card__toggle"), /min-height: 44px;/);
  assert.match(css, /@media \(min-height: 501px\) and \(min-width: 1100px\) \{\n  [^\n]+ \.tx-grid \{\n    grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
  assert.doesNotMatch(css, /@media \(min-width: 1100px\) and \(min-height: 501px\) \{\n  [^\n]*\.tx-grid \{/, "the desktop media prelude belongs to the header rules: HDR-02 reads the first block with it");
});

test("TECH-BOOK: app.js renders the Book tab only through the active-tab renderers", () => {
  const source = read("scripts/app.js");
  assert.match(source, /renderTechniquesPanel,\n  renderTechniqueBookPanel,\n  clearTechniqueDrafts,/);
  assert.match(source, /\} else if \(tabId === "technique-book"\) \{\n    renderTechniqueBookPanel\(state\);\n  \} else if \(tabId === "inventory"\) \{/);
  assert.match(source, /\} else if \(tabId === "technique-book"\) \{\n    renderTechniqueBookPanel\(state\);\n  \} else if \(tabId === "spells"\) \{/);
  assert.equal(source.match(/renderTechniqueBookPanel\(state\)/g)?.length, 2, "only the two active-tab branches render the Book");
  assert.equal(source.match(/renderTechniquesPanel\(state\)/g)?.length, 2, "the Techniques panel is not rendered anywhere else");
});

test("TECH-BOOK: the Book panel is cleared for a hero without techniques", () => {
  let cleared = 0;
  const panel = { innerHTML: "stale", dataset: {}, replaceChildren() { cleared += 1; } };
  const priorDocument = globalThis.document;
  globalThis.document = { getElementById: (id) => (id === "techniqueBookPanel" ? panel : null) };
  try {
    tech.renderTechniqueBookPanel(structuredClone(aurelia));
    assert.equal(cleared, 1);
  } finally {
    if (priorDocument === undefined) delete globalThis.document;
    else globalThis.document = priorDocument;
  }
});

test("TECH-BOOK: cards in the Techniques tab offer Apply or a battle hint, never selection buttons", () => {
  const character = structuredClone(sara);
  character.monk.ordinaryTechniqueIds = MONK_TECHNIQUES
    .filter((item) => Number(item.minimumMonkLevel) <= 13).map((item) => item.id);
  const derived = getDerivedStats(character);
  const apply = tech.renderTechniqueCard(entry("ll-monk:typhoon-strike"), character, derived, { context: "mine" });
  assert.match(apply, /<button type="button" class="primary" data-technique-use="ll-monk:typhoon-strike"/);
  assert.match(apply, />Применить<\/button>/);
  assert.doesNotMatch(apply, /tx-card__hint/);
  const hint = tech.renderTechniqueCard(entry("ll-monk:deflect-strike"), character, derived, { context: "mine" });
  assert.match(hint, /<span class="tx-card__hint">В бою: в разделе «По мне атакуют»<\/span>/);
  assert.doesNotMatch(hint, /data-technique-use|data-technique-draft/);
  assert.doesNotMatch(apply + hint, /Оригинал и источник|Уровень \d/);
});

test("TECH-BOOK: Book cards follow the draft state", () => {
  const character = structuredClone(sara);
  const derived = getDerivedStats(character);
  const base = { context: "book", expanded: false, signatureIds: new Set(Object.values(character.monk.signatureTechniqueSlots)) };
  const idle = tech.renderTechniqueCard(entry("ll-monk:crippling-strike"), character, derived, base);
  assert.match(idle, /<span class="tx-card__hint">Выбрана · действует<\/span>/);
  assert.doesNotMatch(idle, /data-technique-draft/);
  const free = tech.renderTechniqueCard(entry("ll-monk:arresting-strike"), character, derived, base);
  assert.match(free, /<span class="tx-card__hint">Доступна<\/span>/);

  const draft = { ordinaryTechniqueIds: [...character.monk.ordinaryTechniqueIds] };
  const pick = tech.renderTechniqueCard(entry("ll-monk:arresting-strike"), character, derived,
    { ...base, draft, canPick: true });
  assert.match(pick, /<button type="button" class="gold" data-technique-draft="ll-monk:arresting-strike" data-desired="select" aria-pressed="false" >Выбрать<\/button>/);
  assert.match(pick, /data-selected="false"/);
  const full = tech.renderTechniqueCard(entry("ll-monk:arresting-strike"), character, derived,
    { ...base, draft, canPick: false });
  assert.match(full, /data-desired="select" aria-pressed="false" disabled>Выбрать<\/button>/);
  const drop = tech.renderTechniqueCard(entry("ll-monk:crippling-strike"), character, derived,
    { ...base, draft, canPick: false });
  assert.match(drop, /<button type="button" class="danger" data-technique-draft="ll-monk:crippling-strike" data-desired="remove" aria-pressed="true" >Убрать из набора<\/button>/);
  assert.match(drop, /tx-card is-selected/);
  const signature = tech.renderTechniqueCard(entry("ll-monk:stunning-strike"), character, derived,
    { ...base, draft, canPick: true });
  assert.match(signature, /Подклассовая техника меняется отдельно/);
  assert.match(signature, /<span class="tx-badge">Подклассовая<\/span>/);
  assert.doesNotMatch(signature, /data-technique-draft/);
  const locked = tech.renderTechniqueCard(entry("ll-monk:conjure-previous-life"), { ...character, profile: { ...character.profile, level: 12 } },
    derived, { ...base, draft, canPick: true });
  assert.match(locked, /tx-badge--lock">С 13 уровня<\/span>/);
  assert.match(locked, /data-desired="select" aria-pressed="false" disabled>/);
});

test("TECH-BOOK: the Techniques tab and the Book keep separate search state", () => {
  const handlers = { mine: {}, book: {} };
  const makePanel = (name) => {
    const cards = [{
      dataset: { selected: "true", available: "true", level: "3", source: "core", type: "active", targetSave: "none", activationGroup: "hit" },
      textContent: "Ошеломляющий удар",
      hidden: false,
    }];
    return {
      cards,
      innerHTML: "",
      dataset: {},
      addEventListener(type, handler) { (handlers[name][type] ??= []).push(handler); },
      contains: () => true,
      querySelector() { return null; },
      querySelectorAll(selector) { return selector === "[data-technique-card]" ? cards : []; },
      replaceChildren() {},
    };
  };
  const mine = makePanel("mine");
  const book = makePanel("book");
  const priorDocument = globalThis.document;
  globalThis.document = {
    getElementById(id) {
      if (id === "techniquesPanel") return mine;
      if (id === "techniqueBookPanel") return book;
      return null;
    },
    querySelector(selector) { return selector === ".page" ? { dataset: { screen: "sheet" } } : null; },
  };
  try {
    const state = structuredClone(sara);
    tech.renderTechniquesPanel(state);
    tech.renderTechniqueBookPanel(state);
    assert.equal(mine.cards[0].hidden, false);
    const field = { value: "несуществующее слово" };
    handlers.book.input[0]({ target: { closest: () => field, isComposing: false }, isComposing: false });
    assert.equal(book.cards[0].hidden, true, "the Book filters by its own search");
    tech.renderTechniquesPanel(state);
    assert.equal(mine.cards[0].hidden, false, "the Techniques tab ignores the Book search");
    const chip = {
      isConnected: true,
      dataset: { techniqueActivation: "reaction" },
      matches: (selector) => selector === "[data-technique-activation]",
      closest: (selector) => (selector === "button" ? chip : null),
    };
    handlers.book.click[0]({ target: chip });
    tech.renderTechniquesPanel(state);
    assert.equal(mine.cards[0].hidden, false, "the Techniques tab ignores the Book activation filter");
  } finally {
    if (priorDocument === undefined) delete globalThis.document;
    else globalThis.document = priorDocument;
  }
});

test("TECH-BOOK: a successful replacement re-renders the panel right after the draft is dropped", () => {
  const source = read("scripts/render/render-techniques.js");
  assert.match(source, /pendingDrafts\.delete\(key\);\n\s+rerenderTechniquePanel\(kind, getState\(\)\);/);
});

test("TECH-BOOK: Sara's seven tabs drop the header icons between 1100 and 1279 px in the compact header", () => {
  const css = read("styles/sara-ux-v12.css");
  const start = css.indexOf("@media (min-width: 1100px) and (max-width: 1279px) and (min-height: 501px) {");
  assert.ok(start >= 0, "compact header media block");
  const block = css.slice(start, css.indexOf("\n}\n", start));
  assert.ok(block.includes(`${PFX} .page[data-character-id="sara-velaris"] > .topbar[data-compact] > nav.tabs .tab-btn__icon,`));
  assert.ok(block.includes(`${PFX} .page[data-character-id="sara-velaris"] > .topbar[data-compact] > nav.tabs .tab-btn__icon svg {`));
  assert.match(block, /display: none;/);
});

test("TECH-BOOK: Sara's compact header gives the seven tab labels more room between 1100 and 1279 px", () => {
  const css = read("styles/sara-ux-v12.css");
  const start = css.indexOf("@media (min-width: 1100px) and (max-width: 1279px) and (min-height: 501px) {");
  assert.ok(start >= 0, "compact header media block");
  const block = css.slice(start, css.indexOf("\n}\n", start));
  const sara = `${PFX} .page[data-character-id="sara-velaris"] > .topbar[data-compact] > nav.tabs`;
  assert.ok(block.includes(`  ${sara} {\n    gap: 2px;\n  }`));
  assert.ok(block.includes(`  ${sara} .tab-btn {\n    padding: 0 2px;\n  }`));
  assert.ok(block.includes(`  ${PFX} .page[data-character-id="sara-velaris"] > .topbar.topbar.topbar[data-compact] #heroName {\n    max-width: 300px;\n  }`));
});

test("TECH-ICONS: the cards draw their icons from the technique sprite", () => {
  const css = read("styles/sara-ux-v12.css");
  const source = read("scripts/render/render-techniques.js");
  assert.ok(source.includes('<span class="tx-card__icon" data-tx-icon="${techniqueIconName(entry)}" aria-hidden="true"></span>'));
  assert.doesNotMatch(source, /icon\(techniqueIconName/);
  assert.doesNotMatch(source, /from "\.\/icons\.js"/);
  assert.ok(source.includes('const ACTIVATION_ICONS = {\n  hit: "hit",\n  reaction: "reaction",\n  "bonus-action": "bonus",\n  action: "action",\n  passive: "passive",\n  "after-roll": "roll",\n  "on-miss": "miss",\n  "replace-attack": "swap",\n};'));
  assert.ok(source.includes('if (entry.category === "choice") return "choice";\n  return ACTIVATION_ICONS[entry.activation] ?? "ki";'));
  const block = (selector) => {
    const start = css.indexOf(`${PFX} ${selector} {`);
    assert.ok(start >= 0, `missing rule: ${selector}`);
    return css.slice(start).match(/\{([^}]*)\}/)[1];
  };
  assert.match(block(".tx-card__icon"), /width: 48px;/);
  assert.match(block(".tx-card__icon"), /height: 48px;/);
  assert.match(block(".tx-card__icon"), /url\("\.\.\/assets\/technique-icons\.webp"\)/);
  assert.match(block(".tx-card__icon"), /\/ 400% 300% no-repeat;/);
  assert.doesNotMatch(css, /\.tx-card__icon svg/);
  const cells = {
    hit: [0, 0], reaction: [1, 0], bonus: [2, 0], action: [3, 0], passive: [0, 1],
    roll: [1, 1], miss: [2, 1], swap: [3, 1], choice: [0, 2], ki: [1, 2],
  };
  for (const [name, [x, y]] of Object.entries(cells)) {
    const rule = block(`.tx-card__icon[data-tx-icon="${name}"]`);
    assert.ok(rule.includes(`--tx-x: ${x};`) && rule.includes(`--tx-y: ${y};`), name);
  }
  assert.match(css, /@media \(max-width: 720px\) \{\n  [^\n]+ \.tx-card \{\n    min-height: 64px;\n    padding-left: 64px;\n  \}\n\n  [^\n]+ \.tx-card__icon \{\n    width: 40px;\n    height: 40px;\n  \}\n\}/);
  assert.ok(existsSync("assets/technique-icons.webp"));
  assert.ok(statSync("assets/technique-icons.webp").size <= 110 * 1024);
  assert.ok(read("tools/prepare-web.mjs").includes('"assets/technique-icons.webp"'));
});
