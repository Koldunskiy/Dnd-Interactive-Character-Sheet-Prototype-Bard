import test from "node:test";
import assert from "node:assert/strict";
import { character as aurelia } from "../../data/character.js";
import { edvin } from "../../data/edvin.js";
import { sara } from "../../data/sara.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import {
  buildWeaponAttackProfiles,
  getAttacksPerAction,
  getSpeedFeet,
  withCombatCore,
} from "../../scripts/rules/combat-core.js";

test("every character sheet exposes shared combat core fields", () => {
  for (const character of [aurelia, edvin, sara]) {
    const derived = getDerivedStats(structuredClone(character));
    assert.equal(typeof derived.attacksPerAttackAction, "number");
    assert.equal(typeof derived.speedFeet, "number");
    assert.equal(typeof derived.attackProfiles, "object");
  }
});

test("Extra Attack is resolved by class definitions and features", () => {
  const lowLevelAurelia = structuredClone(aurelia);
  lowLevelAurelia.profile.level = 4;
  lowLevelAurelia.classFeatures = lowLevelAurelia.classFeatures.filter(
    (feature) => !String(feature?.id ?? "").startsWith("extra-attack") &&
      feature?.name !== "Дополнительная атака",
  );
  assert.equal(getAttacksPerAction(lowLevelAurelia), 1);
  assert.equal(getAttacksPerAction(sara), 2);
  assert.equal(getAttacksPerAction(edvin), 2);

  const custom = structuredClone(aurelia);
  custom.profile.level = 5;
  custom.classFeatures.push({
    id: "extra-attack",
    name: "Дополнительная атака",
    level: 5,
  });
  assert.equal(getAttacksPerAction(custom), 2);
});

test("weapon attack profiles are normalized across sheets", () => {
  for (const character of [aurelia, edvin, sara]) {
    const derived = getDerivedStats(structuredClone(character));
    assert.ok(Object.keys(derived.attackProfiles).length > 0);
  }
  const profile = buildWeaponAttackProfiles(aurelia, [{
    id: "rapier",
    attackBonus: 7,
    damageDice: "1d8",
    damageBonus: 3,
    damageType: "piercing",
    name: "Рапира",
    properties: ["фехтовальное"],
  }], 4);
  assert.deepEqual(profile.rapier, {
    attackAbility: 3,
    attackBonus: 7,
    damageDice: "1d8",
    damageModifier: 3,
    attackKind: "weapon",
    melee: true,
    damageType: "piercing",
    name: "Рапира",
    properties: ["фехтовальное"],
  });
});

test("speed fallbacks follow monk, combat, profile and race priority", () => {
  assert.equal(getSpeedFeet({}, { monk: { speedFeet: 50 } }), 50);
  assert.equal(getSpeedFeet({ combat: { speedFeet: 40 }, profile: { speedFeet: 30 }, raceDetails: { speedFeet: 25 } }), 40);
  assert.equal(getSpeedFeet({ profile: { speedFeet: 35 }, raceDetails: { speedFeet: 25 } }), 35);
  assert.equal(getSpeedFeet({ raceDetails: { speedFeet: 25 } }), 25);
  assert.equal(getSpeedFeet({}), null);

  const character = structuredClone(aurelia);
  const derived = withCombatCore(character, {});
  assert.equal(derived.speedFeet, 30);
});
