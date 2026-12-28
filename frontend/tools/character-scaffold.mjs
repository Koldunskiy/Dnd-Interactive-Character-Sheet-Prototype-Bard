import { rm, stat, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

import { CHARACTER_DESCRIPTORS } from "../scripts/characters.js";
import { THEME_IDS } from "../scripts/themes.js";
import { buildManifest, collectCharacterModules } from "./character-tools.mjs";

const NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EXPORT_PATTERN = /^[a-z][A-Za-z0-9]*$/;
const SKILL_IDS = [
  "athletics", "acrobatics", "sleightOfHand", "stealth", "arcana", "history",
  "investigation", "nature", "religion", "animalHandling", "insight", "medicine",
  "perception", "survival", "deception", "intimidation", "performance", "persuasion",
];

function requireText(value, label) {
  if (typeof value !== "string" || !value.trim()) throw new Error(`The ${label} is required.`);
  return value.trim();
}

function toExportName(file) {
  return file.replace(/-([a-z0-9])/g, (_, char) => char.toUpperCase());
}

export function createGenericCharacter({ id, name, className, subclass, level }) {
  const hp = 8 + (level - 1) * 5;
  return {
    schemaVersion: 1,
    profile: {
      id, name, race: "", size: "Средний", alignment: "", className, subclass, subclassId: "",
      background: "", level, rulesetId: "generic-2014", proficiencyBonusOverride: null,
      age: null, height: null, weight: null, eyes: "", skin: "", hair: "", summary: "",
      media: null, player: "", source: "", sourceVersion: "",
    },
    ui: {
      abilitiesEditable: false,
      activeEffects: [],
      hpAdjustAmount: 1,
      turn: { actionUsed: false, bonusActionUsed: false, reactionUsed: false, turnNumber: 1 },
      melee: { expandedCardIds: [] },
    },
    abilities: { strength: 10, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 },
    raceDetails: { name: "", source: "", size: "Средний", speedFeet: 30, speedMeters: 9, languages: [], traits: [] },
    backgroundDetails: { name: "", source: "", proficiencies: { skills: [], tools: [] }, membership: "" },
    savingThrows: {
      strength: { proficient: false }, dexterity: { proficient: false }, constitution: { proficient: false },
      intelligence: { proficient: false }, wisdom: { proficient: false }, charisma: { proficient: false },
    },
    combat: {
      hitDie: 8,
      hitDice: { total: level, remaining: level },
      speedFeet: 30,
      initiativeBonusExtra: 0,
      initiativeAdvantage: false,
      concentration: "",
      hp: { current: hp, temp: 0, maxOverride: null },
      armorBonusExtra: 0,
      shieldBonus: 0,
      proficiencies: { armor: [], weapons: [] },
      features: { features: [] },
    },
    classFeatures: [],
    spellcasting: {
      ability: "charisma",
      cantripIds: [],
      preparedSpellIds: [],
      grantedSpellIds: [],
      slotsUsed: {},
      notes: "",
    },
    skills: SKILL_IDS.map((skillId) => ({ id: skillId, proficient: false, expertise: false, source: null })),
    proficiencies: { tools: [], languages: [] },
    inventory: {
      items: [],
      currency: { gp: 0 },
      currencyStatus: "",
      otherItemsStatus: "",
      notes: "",
    },
    lore: {
      noteEntries: [],
      notesMigrationVersion: 1,
      biography: "",
      bond: "",
      flaw: "",
      player: "",
      source: "",
      sourceVersion: "",
    },
  };
}

export function createCharacterMeta({ id, file, exportName, theme }) {
  return {
    exportName,
    descriptor: {
      storageKey: `character-sheet:${id}:v1`,
      rulesetId: "generic-2014",
      dataModule: `data/${file}.js`,
      classModule: "generic",
      persistence: { validator: "generic", schemaVersion: 1 },
      ui: { shell: "sheet", theme },
      capabilities: {
        battleConsole: true,
        techniques: false,
        spells: false,
        spellLibrary: false,
        infusions: false,
      },
      tabs: ["profile", "sheet", "melee", "inventory", "lore"],
    },
  };
}

export function renderCharacterSource(options) {
  const character = createGenericCharacter(options);
  const meta = createCharacterMeta(options);
  return [
    "// Заготовка создана tools/new-character.mjs. Значения - заглушки: замените данными персонажа.",
    "// Непроверенные факты помечайте needsConfirmation: true (как в data/edvin.js).",
    "// После правок: npm run character:build, затем npm run character:check.",
    `export const ${options.exportName} = ${JSON.stringify(character, null, 2)};`,
    "",
    `export const characterMeta = ${JSON.stringify(meta, null, 2)};`,
    "",
  ].join("\n");
}

export async function scaffoldCharacter({ projectRoot, options }) {
  const id = requireText(options?.id, "id");
  if (!NAME_PATTERN.test(id)) throw new Error(`Invalid id: ${id}. Use lowercase latin letters, digits and hyphens.`);
  const file = options.file === undefined ? id : requireText(options.file, "file");
  if (!NAME_PATTERN.test(file)) throw new Error(`Invalid file: ${file}. Use lowercase latin letters, digits and hyphens.`);
  const classModule = options.classModule ?? "generic";
  const rulesetId = options.rulesetId ?? "generic-2014";
  if (classModule !== "generic" || rulesetId !== "generic-2014") {
    throw new Error("The scaffold supports only classModule generic with ruleset generic-2014. Other classes need a class-specific skeleton (see docs/character-template.md).");
  }
  const name = requireText(options.name, "name");
  const className = requireText(options.className, "className");
  const subclass = requireText(options.subclass, "subclass");
  const level = options.level;
  if (!Number.isInteger(level) || level < 1 || level > 20) throw new Error("The level must be an integer from 1 to 20.");
  const theme = options.theme;
  if (!THEME_IDS.includes(theme)) throw new Error(`Unknown theme: ${theme}.`);
  const exportName = options.exportName ?? toExportName(file);
  if (!EXPORT_PATTERN.test(exportName) || exportName === "characterMeta") {
    throw new Error(`Invalid export name: ${exportName}. Pass an explicit exportName.`);
  }
  if (CHARACTER_DESCRIPTORS[id]) throw new Error(`Character id is already used: ${id}.`);
  const target = resolve(projectRoot, "data", `${file}.js`);
  try {
    await stat(target);
    throw new Error(`File already exists: data/${file}.js.`);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const existing = await collectCharacterModules({ projectRoot });
  if (existing.some((module) => module.defaults?.profile?.id === id)) {
    throw new Error(`Character id is already used: ${id}.`);
  }
  const source = renderCharacterSource({ id, file, name, className, subclass, level, theme, exportName });
  await writeFile(target, source, "utf8");
  const result = await buildManifest({ projectRoot, write: true });
  if (!result.ok) {
    await rm(target, { force: true });
    throw new Error(result.problems.join("\n"));
  }
  return { id, file: `data/${file}.js`, exportName };
}
