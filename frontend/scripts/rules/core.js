export const ABILITY_KEYS = [
  "strength",
  "dexterity",
  "constitution",
  "intelligence",
  "wisdom",
  "charisma",
];

export const ABILITY_SHORT_MAP = {
  str: "strength",
  dex: "dexterity",
  con: "constitution",
  int: "intelligence",
  wis: "wisdom",
  cha: "charisma",
};

export const SKILL_ID_META = {
  athletics: { ability: "strength" },
  acrobatics: { ability: "dexterity" },
  sleightOfHand: { ability: "dexterity" },
  stealth: { ability: "dexterity" },

  arcana: { ability: "intelligence" },
  history: { ability: "intelligence" },
  investigation: { ability: "intelligence" },
  nature: { ability: "intelligence" },
  religion: { ability: "intelligence" },

  animalHandling: { ability: "wisdom" },
  insight: { ability: "wisdom" },
  medicine: { ability: "wisdom" },
  perception: { ability: "wisdom" },
  survival: { ability: "wisdom" },

  deception: { ability: "charisma" },
  intimidation: { ability: "charisma" },
  performance: { ability: "charisma" },
  persuasion: { ability: "charisma" },
};

export const PROFICIENCY_BY_LEVEL = [
  { min: 1, max: 4, value: 2 },
  { min: 5, max: 8, value: 3 },
  { min: 9, max: 12, value: 4 },
  { min: 13, max: 16, value: 5 },
  { min: 17, max: 20, value: 6 },
];

export const BARD_PROGRESSION = {
  1: {
    cantripsKnown: 2,
    spellsKnown: 4,
    bardicDie: "1d6",
    slots: { 1: 2 },
  },
  2: {
    cantripsKnown: 2,
    spellsKnown: 5,
    bardicDie: "1d6",
    slots: { 1: 3 },
  },
  3: {
    cantripsKnown: 2,
    spellsKnown: 6,
    bardicDie: "1d6",
    slots: { 1: 4, 2: 2 },
  },
  4: {
    cantripsKnown: 3,
    spellsKnown: 7,
    bardicDie: "1d6",
    slots: { 1: 4, 2: 3 },
  },
  5: {
    cantripsKnown: 3,
    spellsKnown: 8,
    bardicDie: "1d8",
    slots: { 1: 4, 2: 3, 3: 2 },
  },
  6: {
    cantripsKnown: 3,
    spellsKnown: 9,
    bardicDie: "1d8",
    slots: { 1: 4, 2: 3, 3: 3 },
  },
  7: {
    cantripsKnown: 3,
    spellsKnown: 10,
    bardicDie: "1d8",
    slots: { 1: 4, 2: 3, 3: 3, 4: 1 },
  },
  8: {
    cantripsKnown: 3,
    spellsKnown: 11,
    bardicDie: "1d8",
    slots: { 1: 4, 2: 3, 3: 3, 4: 2 },
  },
  9: {
    cantripsKnown: 3,
    spellsKnown: 12,
    bardicDie: "1d8",
    slots: { 1: 4, 2: 3, 3: 3, 4: 3, 5: 1 },
  },
  10: {
    cantripsKnown: 4,
    spellsKnown: 14,
    bardicDie: "1d10",
    slots: { 1: 4, 2: 3, 3: 3, 4: 3, 5: 2 },
  },
  11: {
    cantripsKnown: 4,
    spellsKnown: 15,
    bardicDie: "1d10",
    slots: { 1: 4, 2: 3, 3: 3, 4: 3, 5: 2, 6: 1 },
  },
  12: {
    cantripsKnown: 4,
    spellsKnown: 15,
    bardicDie: "1d10",
    slots: { 1: 4, 2: 3, 3: 3, 4: 3, 5: 2, 6: 1 },
  },
  13: {
    cantripsKnown: 4,
    spellsKnown: 16,
    bardicDie: "1d10",
    slots: { 1: 4, 2: 3, 3: 3, 4: 3, 5: 2, 6: 1, 7: 1 },
  },
  14: {
    cantripsKnown: 4,
    spellsKnown: 18,
    bardicDie: "1d10",
    slots: { 1: 4, 2: 3, 3: 3, 4: 3, 5: 2, 6: 1, 7: 1 },
  },
  15: {
    cantripsKnown: 4,
    spellsKnown: 19,
    bardicDie: "1d12",
    slots: { 1: 4, 2: 3, 3: 3, 4: 3, 5: 2, 6: 1, 7: 1, 8: 1 },
  },
  16: {
    cantripsKnown: 4,
    spellsKnown: 19,
    bardicDie: "1d12",
    slots: { 1: 4, 2: 3, 3: 3, 4: 3, 5: 2, 6: 1, 7: 1, 8: 1 },
  },
  17: {
    cantripsKnown: 4,
    spellsKnown: 20,
    bardicDie: "1d12",
    slots: { 1: 4, 2: 3, 3: 3, 4: 3, 5: 2, 6: 1, 7: 1, 8: 1, 9: 1 },
  },
  18: {
    cantripsKnown: 4,
    spellsKnown: 22,
    bardicDie: "1d12",
    slots: { 1: 4, 2: 3, 3: 3, 4: 3, 5: 3, 6: 1, 7: 1, 8: 1, 9: 1 },
  },
  19: {
    cantripsKnown: 4,
    spellsKnown: 22,
    bardicDie: "1d12",
    slots: { 1: 4, 2: 3, 3: 3, 4: 3, 5: 3, 6: 2, 7: 1, 8: 1, 9: 1 },
  },
  20: {
    cantripsKnown: 4,
    spellsKnown: 22,
    bardicDie: "1d12",
    slots: { 1: 4, 2: 3, 3: 3, 4: 3, 5: 3, 6: 2, 7: 2, 8: 1, 9: 1 },
  },
};

export function clampCharacterLevel(level) {
  const numericLevel = Math.floor(Number(level));

  if (Number.isNaN(numericLevel)) {
    return 1;
  }

  return Math.min(20, Math.max(1, numericLevel));
}

export function getBardProgression(level) {
  return BARD_PROGRESSION[clampCharacterLevel(level)] ?? BARD_PROGRESSION[1];
}

export function getBardCantripLimit(level) {
  return getBardProgression(level).cantripsKnown ?? 0;
}

export function getBardSpellsKnownLimit(level) {
  return getBardProgression(level).spellsKnown ?? 0;
}

export function getBardSpellSlots(level) {
  return { ...getBardProgression(level).slots };
}

export function getBardicInspirationDie(level) {
  return getBardProgression(level).bardicDie ?? "1d6";
}

export const TURN_TRACKER_META = [
  { key: "actionUsed" },
  { key: "bonusActionUsed" },
  { key: "reactionUsed" },
];