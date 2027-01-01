import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { character as aurelia } from "../../data/character.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";

const STYLE = { name: "Дуэлянт", damageBonus: 2 };

async function readArchitecture() {
  return readFile(new URL("../../docs/architecture.md", import.meta.url), "utf8");
}

function weapon(id, overrides = {}) {
  return {
    id,
    type: "weapon",
    name: id,
    quantity: 1,
    equipped: true,
    attuned: false,
    notes: "",
    tags: [],
    weapon: {
      category: "martial-melee",
      attackStat: "strength",
      damageDice: "1d8",
      damageType: "колющий",
      properties: [],
      range: null,
      twoHanded: false,
      finesse: false,
      thrown: false,
      magicalBonusAttack: 0,
      magicalBonusDamage: 0,
      proficiencyName: null,
      proficient: true,
      ...overrides,
    },
  };
}

function deriveWeapons(items, { style = STYLE, shieldBonus = 0 } = {}) {
  const character = structuredClone(aurelia);
  character.inventory.items = items;
  character.combat.fightingStyle = style;
  character.combat.shieldBonus = shieldBonus;
  return Object.fromEntries(getDerivedStats(character).weapons.map((entry) => [entry.id, entry]));
}

test("one one-handed melee weapon gets the Dueling bonus", () => {
  const items = [weapon("rapier")];
  const withStyle = deriveWeapons(items).rapier;
  const withoutStyle = deriveWeapons(items, { style: { name: "Защита", damageBonus: 2 } }).rapier;

  assert.equal(withStyle.duelingApplies, true);
  assert.equal(withStyle.damageBonus - withoutStyle.damageBonus, 2);
});

test("a melee weapon and a shield keep the Dueling bonus", () => {
  const result = deriveWeapons([weapon("rapier")], { shieldBonus: 2 });

  assert.equal(result.rapier.duelingApplies, true);
});

test("two one-handed melee weapons get no Dueling bonus", () => {
  const result = deriveWeapons([weapon("rapier"), weapon("shortsword")]);

  assert.equal(result.rapier.duelingApplies, false);
  assert.equal(result.shortsword.duelingApplies, false);
});

test("a two-handed melee weapon gets no Dueling bonus", () => {
  const result = deriveWeapons([weapon("greatsword", { twoHanded: true })]);

  assert.equal(result.greatsword.duelingApplies, false);
});

test("a ranged weapon alone gets no Dueling bonus", () => {
  const result = deriveWeapons([weapon("crossbow", { category: "ranged" })]);

  assert.equal(result.crossbow.duelingApplies, false);
});

test("an equipped ranged weapon does not cancel the bonus of the single melee weapon", () => {
  const result = deriveWeapons([weapon("rapier"), weapon("crossbow", { category: "ranged" })]);

  assert.equal(result.rapier.duelingApplies, true);
  assert.equal(result.crossbow.duelingApplies, false);
});

test("one-handed and two-handed melee weapons together get no Dueling bonus", () => {
  const result = deriveWeapons([weapon("rapier"), weapon("greatsword", { twoHanded: true })]);

  assert.equal(result.rapier.duelingApplies, false);
  assert.equal(result.greatsword.duelingApplies, false);
});

test("another fighting style gives no Dueling bonus", () => {
  const result = deriveWeapons([weapon("rapier")], { style: { name: "Защита", damageBonus: 2 } });

  assert.equal(result.rapier.duelingApplies, false);
});

test("the architecture notes describe the Dueling rule", async () => {
  const text = await readArchitecture();

  assert.match(text, /Дуэлянт/);
  assert.match(text, /ровно одно оружие ближнего боя/);
});
