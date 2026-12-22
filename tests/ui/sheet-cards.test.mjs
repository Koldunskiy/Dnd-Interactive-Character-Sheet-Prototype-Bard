import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { character as aurelia } from "../../data/character.js";
import { sara } from "../../data/sara.js";
import { edvin } from "../../data/edvin.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import * as profileModule from "../../scripts/render/render-profile.js";
import { isSaraUxV12, setSaraUxV12 } from "../../scripts/render/shared/sara-ux-flag.js";

const { renderProfile, resetProfileEditing, toggleProfileEditing, bindSaraV12SkillDisclosure } = profileModule;
const css = fs.readFileSync("styles/sara-ux-sheet-tab.css", "utf8");
const ABILITIES = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"];
const SKILLS_BY_ABILITY = {
  strength: ["athletics"],
  dexterity: ["acrobatics", "sleightOfHand", "stealth"],
  constitution: [],
  intelligence: ["arcana", "history", "investigation", "nature", "religion"],
  wisdom: ["animalHandling", "insight", "medicine", "perception", "survival"],
  charisma: ["deception", "intimidation", "performance", "persuasion"],
};

function withStubDom(character, run) {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const previousV12 = isSaraUxV12();
  setSaraUxV12(true);
  globalThis.document = {
    activeElement: null,
    querySelectorAll: () => [],
    querySelector: (selector) => selector === ".page"
      ? { dataset: { characterId: character.profile.id } }
      : null,
  };
  globalThis.window = {
    matchMedia: () => ({ matches: true, addEventListener() {}, addListener() {} }),
  };
  try {
    return run();
  } finally {
    setSaraUxV12(previousV12);
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
}

function renderPart(character, part, { editing = false } = {}) {
  return withStubDom(character, () => {
    resetProfileEditing(character.profile.id);
    if (editing) toggleProfileEditing(character.profile.id);
    const root = { innerHTML: "" };
    renderProfile(root, structuredClone(character), getDerivedStats(character), part ? { part } : undefined);
    resetProfileEditing(character.profile.id);
    return root.innerHTML;
  });
}

function splitCards(markup) {
  return markup.split('<article class="sheet-ability-card"').slice(1);
}

const CHARACTERS = [["aurelia", aurelia], ["sara-velaris", sara], ["edvin-kholt", edvin]];

for (const [id, character] of CHARACTERS) {
  test(`${id}: sheet part renders six ability cards with their own skills inside`, () => {
    const sheet = renderPart(character, "sheet");
    const cards = splitCards(sheet);
    assert.equal(cards.length, 6);
    ABILITIES.forEach((ability, index) => {
      assert.match(cards[index], new RegExp(`data-sara-ability="${ability}"`), `${id}: card ${index}`);
      const skills = [...cards[index].matchAll(/data-sara-skill="([^"]+)"/g)].map((match) => match[1]);
      assert.deepEqual(skills, SKILLS_BY_ABILITY[ability], `${id}: skills of ${ability}`);
    });
    assert.doesNotMatch(sheet, /<table class="profile-ability-table"/);
    assert.doesNotMatch(sheet, /data-sara-key="profile-skills"/);
  });

  test(`${id}: every ability card keeps check and saving throw rolls and every skill keeps its roll`, () => {
    const sheet = renderPart(character, "sheet");
    const rollKinds = [...sheet.matchAll(/data-open-character-roll data-roll-kind="([^"]+)" data-roll-id="([^"]+)"/g)]
      .map((match) => `${match[1]}:${match[2]}`);
    for (const ability of ABILITIES) {
      assert.ok(rollKinds.includes(`ability-check:${ability}`), `${id}: check ${ability}`);
      assert.ok(rollKinds.includes(`saving-throw:${ability}`), `${id}: save ${ability}`);
    }
    for (const skill of Object.values(SKILLS_BY_ABILITY).flat()) {
      assert.ok(rollKinds.includes(`ability-check:${skill}`), `${id}: skill ${skill}`);
    }
    assert.equal(rollKinds.length, 6 + 6 + 18);
  });

  test(`${id}: default part keeps the old table and skill groups unchanged`, () => {
    const all = renderPart(character, undefined);
    assert.match(all, /data-sara-key="profile-abilities"/);
    assert.match(all, /data-sara-key="profile-skills"/);
    assert.doesNotMatch(all, /sheet-ability-card/);
    assert.doesNotMatch(all, /data-sara-key="sheet-abilities"/);
  });
}

test("editing keeps the save toggles, the skill toggles and the constitution base editor", () => {
  const editing = renderPart(sara, "sheet", { editing: true });
  assert.equal((editing.match(/data-action="saving-throw-toggle"/g) ?? []).length, 6);
  assert.equal((editing.match(/data-action="skill-toggle"/g) ?? []).length, 36);
  const withoutPlanner = editing.replace(/<section class="panel-section ability-planner"[\s\S]*?<\/section>/, "");
  assert.equal((withoutPlanner.match(/data-action="ability-adjust"/g) ?? []).length, 2);
  assert.equal((editing.match(/data-action="ability-adjust"/g) ?? []).length, 14);
  assert.match(editing, /profile-edit-banner/);
});

test("search keeps matching skills, shows the whole card for an ability name and hides empty cards", () => {
  withStubDom(aurelia, () => {
    const derived = getDerivedStats(aurelia);
    const visibleCards = (query) => splitCards(profileModule.buildSheetCardsContent({
      character: structuredClone(aurelia), derived, editing: false, query,
    })).filter((card) => !/^[^>]*\shidden/.test(card)).map((card) => card.match(/data-sara-ability="([^"]+)"/)[1]);
    assert.deepEqual(visibleCards(""), ABILITIES);
    assert.deepEqual(visibleCards("атлет"), ["strength"]);
    assert.deepEqual(visibleCards("мудрость"), ["wisdom"]);
    assert.deepEqual(visibleCards("яяяя"), []);
    const wisdom = profileModule.buildSheetCardsContent({
      character: structuredClone(aurelia), derived, editing: false, query: "мудрость",
    });
    assert.equal((wisdom.match(/data-sara-skill="/g) ?? []).length, 5);
  });
});

test("search input rebuilds the grouped cards for every sheet character", () => {
  for (const [id, character] of CHARACTERS) {
    withStubDom(character, () => {
      resetProfileEditing(character.profile.id);
      const content = { innerHTML: "", hasAttribute: (name) => name === "data-sheet-grouped" };
      const input = { value: "атлет", closest: () => input };
      const handlers = {};
      const root = {
        addEventListener: (name, handler) => { handlers[name] = handler; },
        contains: () => true,
        querySelector: (selector) => selector === "[data-sara-skills-content]" ? content : null,
      };
      bindSaraV12SkillDisclosure(root, structuredClone(character), getDerivedStats(character));
      assert.equal(typeof handlers.input, "function", id);
      handlers.input({ target: input });
      assert.match(content.innerHTML, /sheet-ability-card/, id);
      assert.equal((content.innerHTML.match(/data-sara-skill="/g) ?? []).length, 1, id);
    });
  }
});

test("sheet css: two columns from 760px and a one-column default", () => {
  assert.match(css, /\.sheet-ability-grid \{[^}]*grid-template-columns: minmax\(0, 1fr\);/);
  assert.match(css, /@media \(min-width: 760px\) \{\s*body\.sara-ux\.sara-ux\.sara-ux \.sheet-ability-grid \{[^}]*repeat\(2, minmax\(0, 1fr\)\);/);
  assert.doesNotMatch(css, /data-sara-key="profile-abilities"/);
});
