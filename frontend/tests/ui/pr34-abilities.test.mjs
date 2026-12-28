import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { getCharacterDescriptor } from "../../scripts/characters.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import { buildHeroSectionsModel } from "../../scripts/render/render-profile.js";
import { buildPathModel, renderHeroSections } from "../../scripts/hero-sections.js";

const PREFIX = "body.sara-ux.sara-ux.sara-ux.sx-v11.sx-v12";
const HEROES = ["aurelia", "sara-velaris", "edvin-kholt"];
const ORDER = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"];

const signed = (value) => (value >= 0 ? `+${value}` : `${value}`);

function heroModel(id) {
  const character = structuredClone(getCharacterDescriptor(id)?.defaults);
  assert.ok(character, id);
  const derived = getDerivedStats(character);
  return { character, derived, model: buildHeroSectionsModel(character, derived, []) };
}

function bareModel(extra = {}) {
  return {
    characterId: "test",
    entries: [],
    defaultPins: [],
    pins: [],
    openKeys: new Set(["pin"]),
    path: buildPathModel(5, []),
    aboutPreview: "",
    about: { fields: [], race: null, background: null, passives: [] },
    loreSections: [],
    ...extra,
  };
}

test("the hero model carries six ability pennants in sheet order", () => {
  for (const id of HEROES) {
    const { character, derived, model } = heroModel(id);
    assert.ok(Array.isArray(model.abilities), id);
    assert.deepEqual(model.abilities.map((entry) => entry.id), ORDER, id);
    for (const entry of model.abilities) {
      assert.equal(String(entry.score), String(derived.abilities?.[entry.id] ?? character.abilities?.[entry.id]), `${id} ${entry.id} score`);
      assert.equal(entry.modifier, signed(derived.abilityModifiers[entry.id]), `${id} ${entry.id} modifier`);
      assert.equal(entry.check, signed(derived.abilityChecks?.[entry.id] ?? derived.abilityModifiers[entry.id]), `${id} ${entry.id} check`);
    }
  }
});

test("pennants render first, read-only, with short labels", () => {
  for (const id of HEROES) {
    const html = renderHeroSections(heroModel(id).model);
    const section = html.match(/<section class="hero-abilities"[\s\S]*?<\/section>/)?.[0];
    assert.ok(section, id);
    assert.ok(html.indexOf('class="hero-abilities"') < html.indexOf('data-hero-section="pin"'), id);
    assert.equal((section.match(/class="hero-ability"/g) ?? []).length, 6, id);
    assert.doesNotMatch(section, /<button|data-open-character-roll|data-action=|tabindex/, id);
    for (const label of ["СИЛ", "ЛОВ", "ТЕЛ", "ИНТ", "МДР", "ХАР"]) {
      assert.ok(section.includes(`>${label}<`), `${id} ${label}`);
    }
    assert.match(section, /aria-label="Сила \d+, модификатор [+-]?\d+, проверка [+-]?\d+"/, id);
  }
});

test("a model without abilities renders no pennant section", () => {
  assert.doesNotMatch(renderHeroSections(bareModel()), /hero-abilities/);
  assert.doesNotMatch(renderHeroSections(bareModel({ abilities: [] })), /hero-abilities/);
});

test("styles: pennant grid, shape and wide-screen sizes", () => {
  const css = readFileSync("styles/sara-ux-v12.css", "utf8");
  const rule = (selector) => {
    const start = css.indexOf(`${PREFIX} ${selector} {`);
    assert.ok(start >= 0, `missing rule: ${selector}`);
    return css.slice(start).match(/\{([^}]*)\}/)[1];
  };
  assert.match(rule(".hero-abilities__grid"), /grid-template-columns: repeat\(6, minmax\(0, 1fr\)\);/);
  assert.match(rule(".hero-ability"), /min-width: 0;/);
  assert.match(rule(".hero-ability"), /border-radius: var\(--sx-radius-md\) var\(--sx-radius-md\) 50% 50%;/);
  assert.match(rule(".hero-ability__label"), /font-size: 12px;/);
  assert.match(rule(".hero-ability__mod"), /border-radius: 50%;/);
  assert.match(rule(".hero-ability__mod"), /width: 28px;/);
  const normalized = css.replace(/\r\n/g, "\n");
  assert.ok(normalized.includes(`@media (min-width: 760px) {\n  ${PREFIX} .hero-abilities__grid {`));
});
