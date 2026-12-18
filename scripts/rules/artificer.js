import { ABILITY_KEYS, SKILL_ID_META, TURN_TRACKER_META } from "./core.js";
import { ARTIFICER_SPELLS } from "../../data/artificer-spells.js";
import { SPELL_LIBRARY, SPELL_LIBRARY_BY_ID } from "../../data/spell-library.js";

export const ARTIFICER_RULESET_ID = "artificer-armorer-2014";
export const ARTIFICER_SPELL_SLOTS = Object.freeze({ 1: 4, 2: 3, 3: 3, 4: 1 });

for (const spell of ARTIFICER_SPELLS) {
  if (!SPELL_LIBRARY_BY_ID[spell.id]) {
    SPELL_LIBRARY.push(spell);
    SPELL_LIBRARY_BY_ID[spell.id] = spell;
  }
}

function abilityModifier(score = 10) {
  return Math.floor((Number(score) - 10) / 2);
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

const ARTIFICER_RESOURCE_IDS = new Set([
  "flashOfGenius",
  "defensiveField",
  "spellStoringItem",
]);

export function adjustArtificerResource(character, resourceId, delta) {
  if (!ARTIFICER_RESOURCE_IDS.has(resourceId) ||
      !Number.isInteger(delta) || Math.abs(delta) !== 1) return false;
  const resource = character.combat?.artificerResources?.[resourceId];
  if (!resource || typeof resource !== "object") return false;
  const max = Number(resource.max);
  const current = Number(resource.current);
  if (!Number.isFinite(max) || max < 0 || !Number.isFinite(current)) return false;
  resource.current = clamp(current + delta, 0, max);
  return true;
}

export function restoreArtificerResources(character) {
  const resources = character.combat?.artificerResources ?? {};
  for (const resource of Object.values(resources)) {
    if (!resource || typeof resource !== "object") continue;
    resource.current = Number(resource.max ?? 0);
  }
  character.spellcasting.slotsUsed = {};
  return character;
}

function signed(value) {
  return value >= 0 ? `+${value}` : `${value}`;
}

function getArmorSources(character, abilityModifiers) {
  const items = Array.isArray(character.inventory?.items) ? character.inventory.items : [];
  const armorItem = items.find((item) => item?.equipped && item?.type === "armor" && item?.armor) ?? null;
  const armor = armorItem?.armor ?? {};
  const dexterity = abilityModifiers.dexterity ?? 0;
  const sources = Array.isArray(character.acSources) ? character.acSources : [];
  const activeInfusions = Array.isArray(character.artificer?.infusions)
    ? character.artificer.infusions
    : [];
  const selectedSources = armorItem
    ? sources
    : [
      { name: "Без доспеха", value: 10, model: "base" },
      { name: "Ловкость", value: dexterity, model: "dexterity" },
      ...sources,
    ];
  const shieldEquipped = items.some((item) => item?.id === "shield" && item.equipped);
  const ring = items.find((item) => item?.id === "ring-of-protection" && item.equipped);
  const shieldInfusionActive = activeInfusions.some((infusion) =>
    infusion?.id === "shield-enhanced-defense" &&
    infusion.itemId === "shield" &&
    infusion.status === "Активна");

  return selectedSources.filter((source) =>
    source.field?.startsWith("inventory.items[]") ? source.itemId === armorItem?.id : true)
    .map((source) => {
      let value = Number(source.value ?? 0);
      if (source.field === "inventory.items[].armor.baseAc") {
        value = Number(armor.baseAc ?? value);
      } else if (source.field === "inventory.items[].armor.dexCap") {
        value = armor.dexCap == null
          ? dexterity
          : Math.min(dexterity, Number(armor.dexCap));
      } else if (source.field === "inventory.items[].armor.magicalBonusAc") {
        const infusionActive = activeInfusions.some((infusion) =>
          infusion?.id === source.infusionId &&
          infusion.itemId === armorItem?.id &&
          infusion.status === "Активна");
        value = infusionActive ? Number(armor.magicalBonusAc ?? value) : 0;
      } else if (source.id === "shield-bonus") {
        value = shieldEquipped ? Number(character.combat?.shieldBonus ?? 0) : 0;
      } else if (source.id === "shield-infusion") {
        value = shieldEquipped && shieldInfusionActive ? Number(source.value ?? 0) : 0;
      } else if (source.id === "ring-protection") {
        value = Number(ring?.acBonus ?? 0);
      }
      return {
        name: source.name ?? "Источник КД",
        value,
        model: source.model ?? "extra",
        field: source.field ?? "",
      };
    });
}

function getSkillValues(character, abilityModifiers, proficiencyBonus) {
  const byId = new Map((Array.isArray(character.skills) ? character.skills : [])
    .filter((skill) => skill?.id).map((skill) => [skill.id, skill]));
  return Object.entries(SKILL_ID_META).reduce((result, [id, meta]) => {
    const skill = byId.get(id) ?? {};
    const modifier = abilityModifiers[meta.ability] ?? 0;
    const proficiency = Number(skill.expertise)
      ? proficiencyBonus * 2
      : Number(skill.proficient) ? proficiencyBonus : 0;
    const total = modifier + proficiency;
    result[id] = total;
    result[meta.label] = total;
    return result;
  }, {});
}

function getWeapons(character, abilityModifiers, proficiencyBonus) {
  const items = Array.isArray(character.inventory?.items) ? character.inventory.items : [];
  return items.filter((item) => item?.equipped && item?.type === "weapon" && item.weapon)
    .map((item) => {
      const weapon = item.weapon;
      const modifier = abilityModifiers[weapon.attackStat ?? "strength"] ?? 0;
      const attack = weapon.attackBonusOverride == null
        ? modifier + proficiencyBonus + Number(weapon.magicalBonusAttack ?? 0)
        : Number(weapon.attackBonusOverride);
      const damage = weapon.damageBonusOverride == null
        ? modifier + Number(weapon.magicalBonusDamage ?? 0)
        : Number(weapon.damageBonusOverride);
      return {
        id: item.id,
        name: item.name,
        attackStat: weapon.attackStat ?? "strength",
        attackBonus: attack,
        formattedAttackBonus: signed(attack),
        damageDice: weapon.damageDice ?? "—",
        damageBonus: damage,
        formattedDamageBonus: signed(damage),
        damageType: weapon.damageType ?? "—",
        properties: Array.isArray(weapon.properties) ? weapon.properties : [],
        notes: item.notes ?? "",
        duelingApplies: false,
      };
    });
}

function getSlots(character) {
  const used = character.spellcasting?.slotsUsed ?? {};
  return Object.entries(ARTIFICER_SPELL_SLOTS).map(([levelText, max]) => {
    const level = Number(levelText);
    const raw = Number(used[level]?.used ?? used[level] ?? 0);
    const spent = clamp(raw, 0, max);
    return { level, max, used: spent, available: max - spent };
  });
}

export function getArtificerDerived(character) {
  const level = Number(character.profile?.level ?? 1);
  const scores = character.abilities ?? {};
  const abilityModifiers = ABILITY_KEYS.reduce((result, key) => {
    result[key] = abilityModifier(scores[key]);
    return result;
  }, {});
  const proficiencyBonus = level >= 13 && level <= 16 ? 5 : Math.min(6, Math.max(2, 2 + Math.floor((level - 1) / 4)));
  const savingThrows = ABILITY_KEYS.reduce((result, key) => {
    const proficient = Boolean(character.savingThrows?.[key]?.proficient);
    result[key] = (abilityModifiers[key] ?? 0) +
      (proficient ? proficiencyBonus : 0) +
      Number((character.inventory?.items ?? []).find((item) =>
        item?.id === "ring-of-protection" && item.equipped)?.saveBonus ?? 0);
    return result;
  }, {});
  const skills = getSkillValues(character, abilityModifiers, proficiencyBonus);
  const acSources = getArmorSources(character, abilityModifiers);
  const armorClass = acSources.reduce((sum, source) => sum + source.value, 0);
  const maxHitPoints = Number(character.combat?.hp?.maxOverride ??
    character.combat?.hp?.max ?? 0);
  const currentHitPoints = clamp(Number(character.combat?.hp?.current ?? maxHitPoints), 0, maxHitPoints);
  const initiative = (abilityModifiers.dexterity ?? 0) +
    Number(character.combat?.initiativeBonusExtra ?? 0);
  const spellcastingModifier = abilityModifiers.intelligence ?? 0;
  const spellSaveDc = 8 + proficiencyBonus + spellcastingModifier;
  const spellAttackBonus = proficiencyBonus + spellcastingModifier;
  const spellSlots = level === 13 ? getSlots(character) : [];
  const preparedLimit = level === 13
    ? spellcastingModifier + Math.floor(level / 2)
    : null;
  const preparedCount = Array.isArray(character.spellcasting?.preparedSpellIds)
    ? character.spellcasting.preparedSpellIds.length
    : 0;
  const weapons = getWeapons(character, abilityModifiers, proficiencyBonus);
  const attackFeatures = (character.classFeatures ?? [])
    .filter((feature) => ["guardian-model", "extra-attack-armorer"].includes(feature?.id))
    .map((feature) => ({
      id: feature.id,
      kind: "feature",
      title: feature.name,
      cost: "",
      notes: feature.text,
      tags: ["Бронник"],
    }));
  const unsupportedLevel = level !== 13;
  const turn = character.ui?.turn ?? {};

  return {
    level,
    proficiencyBonus,
    hasJackOfAllTrades: false,
    abilityModifiers,
    abilityChecks: { ...abilityModifiers },
    savingThrows,
    skills,
    skillDisadvantages: character.artificer?.skillDisadvantages ?? {},
    armorClass,
    acSources,
    maxHitPoints,
    currentHitPoints,
    tempHitPoints: Number(character.combat?.hp?.temp ?? 0),
    initiative,
    formattedInitiative: signed(initiative),
    initiativeAdvantage: Boolean(character.combat?.initiativeAdvantage),
    passivePerception: 10 + Number(skills.perception ?? abilityModifiers.wisdom ?? 0),
    spellStats: {
      spellcastingAbility: "intelligence",
      spellcastingModifier,
      spellSaveDc,
      spellAttackBonus,
      formattedSpellAttackBonus: signed(spellAttackBonus),
    },
    spellSaveDc,
    spellAttackBonus,
    formattedSpellAttackBonus: signed(spellAttackBonus),
    weapons,
    spellSlots,
    bardicInspiration: null,
    bardProgression: { cantripsKnown: 0, spellsKnown: 0, bardicDie: null, bardicUses: 0, slots: {} },
    cantripsKnown: (character.spellcasting?.cantripIds ?? []).length,
    spellsKnown: preparedCount,
    preparedLimit,
    preparedCount,
    preparedFreeCount: preparedLimit == null ? null : Math.max(0, preparedLimit - preparedCount),
    unsupportedLevel,
    attacksPerAttackAction: level >= 5 ? 2 : 1,
    artificer: {
      preparedLimit,
      preparedCount,
      preparedFreeCount: preparedLimit == null ? null : Math.max(0, preparedLimit - preparedCount),
      slots: spellSlots,
      resources: character.combat?.artificerResources ?? {},
    },
    combatCards: {
      weapons: weapons.map((weapon) => ({
        id: weapon.id,
        kind: "weapon",
        title: weapon.name,
        attack: weapon.formattedAttackBonus,
        damage: `${weapon.damageDice}${weapon.damageBonus ? ` ${signed(weapon.damageBonus)}` : ""}`,
        damageType: weapon.damageType,
        tags: weapon.properties,
        notes: weapon.notes,
      })),
      features: attackFeatures,
      spells: [],
    },
    turnTracker: {
      turnNumber: Math.max(1, Number(turn.turnNumber ?? 1)),
      items: TURN_TRACKER_META.map((item) => ({
        key: item.key,
        label: item.label,
        used: Boolean(turn[item.key]),
        ready: !Boolean(turn[item.key]),
        stateLabel: Boolean(turn[item.key]) ? item.usedLabel : item.readyLabel,
      })),
    },
    maxHp: maxHitPoints,
    maxHpLegacy: maxHitPoints,
    currentHp: currentHitPoints,
  };
}
