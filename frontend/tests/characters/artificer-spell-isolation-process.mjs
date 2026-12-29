import assert from "node:assert/strict";

const {
  SPELL_LIBRARY,
  SPELL_LIBRARY_BY_ID,
} = await import("../../data/spell-library.js");

const baselineIds = SPELL_LIBRARY.map((spell) => spell.id);
const baselineCount = SPELL_LIBRARY.length;
const baselineIndexCount = Object.keys(SPELL_LIBRARY_BY_ID).length;

await import("../../scripts/derived-stats.js");
await import("../../scripts/rules/artificer.js");
await import("../../scripts/characters.js");

assert.deepEqual(SPELL_LIBRARY.map((spell) => spell.id), baselineIds);
assert.equal(SPELL_LIBRARY.length, baselineCount);
assert.equal(Object.keys(SPELL_LIBRARY_BY_ID).length, baselineIndexCount);

const [
  { ARTIFICER_SPELLS },
  { edvin },
  { getCharacterSpellLibrary },
] = await Promise.all([
  import("../../data/artificer-spells.js"),
  import("../../data/edvin.js"),
  import("../../scripts/selectors/spellcasting.js"),
]);

for (const spell of ARTIFICER_SPELLS) {
  if (!baselineIds.includes(spell.id)) {
    assert.equal(SPELL_LIBRARY_BY_ID[spell.id], undefined);
  }
}

const edvinLibrary = getCharacterSpellLibrary(edvin);
for (const spell of ARTIFICER_SPELLS) {
  assert.equal(edvinLibrary.some((entry) => entry.id === spell.id), true);
}
