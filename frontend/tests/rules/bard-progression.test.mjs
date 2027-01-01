import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { character as aurelia } from "../../data/character.js";
import * as core from "../../scripts/rules/core.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import { buildCharacterSpellCollections } from "../../scripts/selectors/spellcasting.js";

const SPELLS_KNOWN = [4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 15, 16, 18, 19, 19, 20, 22, 22, 22];
const CANTRIPS_KNOWN = [
  ...Array(3).fill(2),
  ...Array(6).fill(3),
  ...Array(11).fill(4),
];
const BARDIC_DIE = [
  ...Array(4).fill("1d6"),
  ...Array(5).fill("1d8"),
  ...Array(5).fill("1d10"),
  ...Array(6).fill("1d12"),
];
const SLOT_MAXIMA = [
  [2],
  [3],
  [4, 2],
  [4, 3],
  [4, 3, 2],
  [4, 3, 3],
  [4, 3, 3, 1],
  [4, 3, 3, 2],
  [4, 3, 3, 3, 1],
  [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 2, 1, 1],
];

function bardAtLevel(level) {
  const character = structuredClone(aurelia);
  character.profile.level = level;
  character.profile.className = "Бард";
  delete character.profile.proficiencyBonusOverride;
  character.spellcasting.slotsUsed = {};
  return character;
}

async function readScript(relativePath) {
  return readFile(new URL(`../../scripts/${relativePath}`, import.meta.url), "utf8");
}

test("the Bard progression table stores the known spells as spellsKnown", () => {
  for (let level = 1; level <= 20; level += 1) {
    const row = core.BARD_PROGRESSION[level];
    assert.equal(row.spellsKnown, SPELLS_KNOWN[level - 1], `level ${level}`);
    assert.equal("preparedSpells" in row, false, `level ${level}`);
  }
});

test("rule limits for levels 1-20 match the PHB 2014 Bard table", () => {
  for (let level = 1; level <= 20; level += 1) {
    const index = level - 1;
    assert.equal(core.getBardSpellsKnownLimit(level), SPELLS_KNOWN[index], `spells, level ${level}`);
    assert.equal(core.getBardCantripLimit(level), CANTRIPS_KNOWN[index], `cantrips, level ${level}`);
    assert.equal(core.getBardicInspirationDie(level), BARDIC_DIE[index], `die, level ${level}`);
    assert.deepEqual(
      Object.values(core.getBardSpellSlots(level)),
      SLOT_MAXIMA[index],
      `slots, level ${level}`,
    );
  }
});

test("Bard derived stats for levels 1-20 match the PHB 2014 table", () => {
  for (let level = 1; level <= 20; level += 1) {
    const index = level - 1;
    const derived = getDerivedStats(bardAtLevel(level));

    assert.equal(derived.level, level);
    assert.equal(derived.spellsKnown, SPELLS_KNOWN[index], `spellsKnown, level ${level}`);
    assert.equal(derived.bardProgression.spellsKnown, SPELLS_KNOWN[index], `progression, level ${level}`);
    assert.equal(derived.cantripsKnown, CANTRIPS_KNOWN[index], `cantrips, level ${level}`);
    assert.equal(derived.bardicInspiration.dice, BARDIC_DIE[index], `die, level ${level}`);
    assert.equal(derived.proficiencyBonus, 2 + Math.floor(index / 4), `proficiency, level ${level}`);
    assert.deepEqual(
      derived.spellSlots.map((slot) => slot.max),
      SLOT_MAXIMA[index],
      `slots, level ${level}`,
    );
  }
});

test("spell collections report the same known-spell limit on both keys", () => {
  for (let level = 1; level <= 20; level += 1) {
    const { limits } = buildCharacterSpellCollections(bardAtLevel(level));

    assert.equal(limits.knownSpells, SPELLS_KNOWN[level - 1], `known, level ${level}`);
    assert.equal(limits.preparedSpells, SPELLS_KNOWN[level - 1], `prepared, level ${level}`);
    assert.equal(limits.cantrips, CANTRIPS_KNOWN[level - 1], `cantrips, level ${level}`);
  }
});

test("the rules code no longer uses the prepared-spells name for the Bard table", async () => {
  const sources = {
    "rules/core.js": await readScript("rules/core.js"),
    "derived-stats.js": await readScript("derived-stats.js"),
    "selectors/spellcasting.js": await readScript("selectors/spellcasting.js"),
  };

  assert.doesNotMatch(sources["rules/core.js"], /preparedSpells/);
  for (const [name, text] of Object.entries(sources)) {
    assert.doesNotMatch(text, /getBardPreparedSpellLimit/, name);
  }
  assert.doesNotMatch(sources["derived-stats.js"], /preparedSpells/);
  assert.match(sources["selectors/spellcasting.js"], /preparedSpellIds/);
  assert.match(sources["selectors/spellcasting.js"], /isPreparedSpellSelected/);
});
