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

test("TECH-BOOK: Sara gets the Book tab after Lore", () => {
  assert.deepEqual(CHARACTER_DESCRIPTORS["sara-velaris"].tabs.slice(-2), ["lore", "technique-book"]);
  assert.ok(!CHARACTER_DESCRIPTORS.aurelia.tabs.includes("technique-book"));
  assert.ok(!CHARACTER_DESCRIPTORS["edvin-kholt"].tabs.includes("technique-book"));
  const descriptor = CHARACTER_DESCRIPTORS["sara-velaris"];
  assert.deepEqual(validateDescriptor(descriptor), []);
  const withoutBook = { ...descriptor, tabs: descriptor.tabs.filter((tab) => tab !== "technique-book") };
  assert.match(validateDescriptor(withoutBook).join(" "), /requires tab technique-book/);
});

test("TECH-BOOK: index.html and chapter art are wired", () => {
  const html = read("index.html");
  assert.equal(html.match(/data-tab="technique-book"/g)?.length, 1);
  assert.equal(html.match(/data-panel="technique-book"/g)?.length, 1);
  assert.equal(html.match(/id="techniqueBookPanel"/g)?.length, 1);
  assert.match(html, /data-tab="technique-book"\s+type="button"\s+aria-label="Книга техник"\s+data-tooltip="Книга техник"/);
  assert.ok(html.includes('<header class="chapter" data-chapter="technique-book"><h2>Книга техник</h2></header>'));
  const css = read("styles/sara-ux-v12.css");
  assert.ok(css.includes(`${PFX} .chapter[data-chapter="technique-book"] {\n  --chapter-image: url("../assets/chapters/technique-book.webp");\n}`));
  assert.ok(css.includes(`${PFX} .topbar[data-chapter="technique-book"] { --mast-art: url("../assets/chapters/technique-book.webp"); }`));
  assert.ok(css.includes(`${PFX} #techniqueBookPanel .sara-tab-heading > h2,`));
  assert.ok(existsSync("assets/chapters/technique-book.webp"));
  assert.ok(statSync("assets/chapters/technique-book.webp").size > 0);
  assert.ok(read("tools/prepare-web.mjs").includes('"assets/chapters/technique-book.webp"'));
});

test("TECH-BOOK: app.js renders and clears the Book panel", () => {
  const source = read("scripts/app.js");
  assert.match(source, /renderTechniquesPanel,\n  renderTechniqueBookPanel,\n/);
  assert.match(source, /\} else if \(tabId === "technique-book"\) \{\n    renderTechniqueBookPanel\(state\);\n/);
  let cleared = 0;
  const panel = { innerHTML: "stale", dataset: {}, replaceChildren() { cleared += 1; } };
  const priorDocument = globalThis.document;
  globalThis.document = { getElementById: (id) => id === "techniqueBookPanel" ? panel : null };
  try {
    tech.renderTechniqueBookPanel(structuredClone(aurelia));
    assert.equal(cleared, 1);
  } finally {
    if (priorDocument === undefined) delete globalThis.document;
    else globalThis.document = priorDocument;
  }
});

test("TECH-BOOK: mine and book cards use tx markup and draft controls", () => {
  const character = structuredClone(sara);
  character.monk.ordinaryTechniqueIds = [...character.monk.ordinaryTechniqueIds, "ll-monk:typhoon-strike"];
  const derived = getDerivedStats(character);
  const strike = MONK_TECHNIQUES.find((item) => item.id === "ll-monk:typhoon-strike");
  const mine = tech.renderTechniqueCard(strike, character, derived, { context: "mine" });
  assert.match(mine, /class="tx-card is-selected"/);
  assert.match(mine, /class="tx-card__icon"/);
  assert.match(mine, /Применить<\/button>/);

  const deflect = MONK_TECHNIQUES.find((item) => item.id === "ll-monk:deflect-strike");
  const hint = tech.renderTechniqueCard(deflect, character, derived, { context: "mine" });
  assert.match(hint, /В бою: в разделе «По мне атакуют»/);

  const draft = { ordinaryTechniqueIds: [...character.monk.ordinaryTechniqueIds] };
  const base = { context: "book", signatureIds: new Set(Object.values(character.monk.signatureTechniqueSlots)) };
  const free = MONK_TECHNIQUES.find((item) => item.id === "ll-monk:arresting-strike");
  const pick = tech.renderTechniqueCard(free, character, derived, { ...base, draft, canPick: true });
  assert.match(pick, /data-technique-draft="ll-monk:arresting-strike" data-desired="select" aria-pressed="false"/);
  assert.match(pick, />Выбрать<\/button>/);
  const drop = tech.renderTechniqueCard(MONK_TECHNIQUES.find((item) => item.id === "ll-monk:crippling-strike"),
    character, derived, { ...base, draft, canPick: false });
  assert.match(drop, /data-desired="remove" aria-pressed="true"/);
  assert.match(drop, />Убрать из набора<\/button>/);
});

test("TECH-BOOK: catalog and mine keep separate filter state", () => {
  const card = {
    text: "Отражение удара", source: "core", type: "active", selected: "true",
    available: "true", level: 3, targetSave: "none", activationGroup: "reaction",
  };
  const view = { mode: "catalog", targetSave: "all", filter: "all", levelFilter: "all",
    source: "all", type: "all", searchQuery: "", activation: "reaction" };
  assert.equal(tech.matchesTechniqueFilters(card, view), true);
  assert.equal(tech.matchesTechniqueFilters(card, { ...view, activation: "hit" }), false);
  const legacy = { ...view };
  delete legacy.activation;
  assert.equal(tech.matchesTechniqueFilters(card, legacy), true);
});

test("TECH-BOOK: successful replacement re-renders before persistence status", () => {
  const source = read("scripts/render/render-techniques.js");
  assert.match(source, /pendingDrafts\.delete\(key\);\n\s+if \(!applied\.persistence\.ok/);
});
