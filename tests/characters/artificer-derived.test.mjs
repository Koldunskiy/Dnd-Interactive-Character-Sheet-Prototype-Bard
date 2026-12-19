import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { edvin } from "../../data/edvin.js";
import { character as aurelia } from "../../data/character.js";
import { ARTIFICER_SPELLS } from "../../data/artificer-spells.js";
import {
  adjustArtificerResource,
  applyArtificerRest,
  restoreArtificerResources,
} from "../../scripts/rules/artificer.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import { getClassResources } from "../../scripts/classes/registry.js";
import { getCharacterDescriptor, usesSheetShell } from "../../scripts/characters.js";
import { openCharacterSession } from "../../scripts/state.js";
import { loadCharacterState } from "../../scripts/storage.js";
import { findMissingSpellIds } from "../../scripts/selectors/spellcasting.js";
import { createActionHandlers } from "../../scripts/action-handlers.js";
import { getSheetHudModel, renderSaraHud } from "../../scripts/render/sara-hud.js";
import {
  renderArmorClassBreakdown,
  renderInfusionsPanel,
} from "../../scripts/render/render-infusions.js";

test("Artificer level-13 derived values and armor source sum", () => {
  const derived = getDerivedStats(structuredClone(edvin));
  assert.equal(derived.armorClass, 25);
  assert.equal(derived.acSources.reduce((sum, source) => sum + source.value, 0), 25);
  assert.equal(derived.savingThrows.constitution, 9);
  assert.equal(derived.savingThrows.intelligence, 11);
  assert.equal(derived.maxHitPoints, 133);
  assert.equal(derived.initiative, 2);
  assert.equal(derived.initiativeAdvantage, true);
  assert.equal(derived.passivePerception, 15);
  assert.equal(derived.skillDisadvantages.stealth, "Помеха из-за тяжёлого доспеха.");
  assert.equal(derived.spellSaveDc, 18);
  assert.equal(derived.spellAttackBonus, 10);
  assert.deepEqual(
    Object.fromEntries([
      "perception", "arcana", "insight", "persuasion", "sleightOfHand",
      "investigation", "history", "nature", "religion", "acrobatics", "stealth",
      "survival", "medicine", "animalHandling", "athletics", "performance",
      "intimidation", "deception",
    ].map((id) => [id, derived.skills[id]])),
    {
      perception: 5,
      arcana: 10,
      insight: 5,
      persuasion: 4,
      sleightOfHand: 7,
      investigation: 5,
      history: 5,
      nature: 5,
      religion: 5,
      acrobatics: 2,
      stealth: 2,
      survival: 0,
      medicine: 0,
      animalHandling: 0,
      athletics: -1,
      performance: -1,
      intimidation: -1,
      deception: -1,
    },
  );
  assert.deepEqual(derived.spellSlots.map(({ max }) => max), [4, 3, 3, 1]);
  assert.equal(derived.preparedLimit, 11);
  assert.equal(derived.preparedCount, 8);
  assert.equal(derived.preparedFreeCount, 3);
  assert.deepEqual(
    derived.weapons.map(({ name, attackBonus, damageDice, damageBonus }) =>
      [name, attackBonus, damageDice, damageBonus]),
    [
      ["Громовые перчатки", 12, "1d8", 7],
      ["Копьё", 5, "1d6", -1],
      ["Кинжал", 7, "1d4", 2],
      ["Громовые перчатки без инфузии", 10, "1d8", 5],
      ["Лёгкий арбалет", 7, "1d8", 2],
    ],
  );
  assert.equal(derived.attacksPerAttackAction, 2);
});

test("Artificer scale armor derives AC 23; unsupported levels omit spell limits", () => {
  const scale = structuredClone(edvin);
  scale.inventory.items.find((item) => item.id === "plate-armor").equipped = false;
  scale.inventory.items.find((item) => item.id === "scale-armor").equipped = true;
  scale.artificer.infusions.find((infusion) => infusion.id === "chest-enhanced-defense").itemId = "scale-armor";
  const scaleDerived = getDerivedStats(scale);
  assert.equal(scaleDerived.armorClass, 23);
  assert.equal(scaleDerived.acSources.reduce((sum, source) => sum + source.value, 0), 23);

  const inactiveArmorInfusion = structuredClone(edvin);
  inactiveArmorInfusion.artificer.infusions.find(
    (infusion) => infusion.id === "chest-enhanced-defense",
  ).status = "Неактивна";
  assert.equal(getDerivedStats(inactiveArmorInfusion).armorClass, 23);

  const reassignedShieldInfusion = structuredClone(edvin);
  reassignedShieldInfusion.artificer.infusions.find(
    (infusion) => infusion.id === "shield-enhanced-defense",
  ).itemId = "plate-armor";
  assert.equal(getDerivedStats(reassignedShieldInfusion).armorClass, 23);

  const unequipped = structuredClone(edvin);
  unequipped.inventory.items.find((item) => item.id === "plate-armor").equipped = false;
  const noArmorDerived = getDerivedStats(unequipped);
  assert.equal(noArmorDerived.armorClass, 17);
  assert.equal(noArmorDerived.acSources.reduce((sum, source) => sum + source.value, 0), 17);

  unequipped.inventory.items.find((item) => item.id === "shield").equipped = false;
  unequipped.inventory.items.find((item) => item.id === "ring-of-protection").equipped = false;
  const unequippedDerived = getDerivedStats(unequipped);
  assert.equal(unequippedDerived.armorClass, 12);
  assert.equal(
    unequippedDerived.acSources.reduce((sum, source) => sum + source.value, 0),
    12,
  );

  const unsupported = structuredClone(edvin);
  unsupported.profile.level = 12;
  const derived = getDerivedStats(unsupported);
  assert.equal(derived.unsupportedLevel, true);
  assert.deepEqual(derived.spellSlots, []);
  assert.equal(derived.preparedLimit, null);
});

test("Artificer resource controls clamp adjustments and long rest restores resources and slots", () => {
  const character = structuredClone(edvin);
  const genius = character.combat.artificerResources.flashOfGenius;
  genius.current = 4;
  assert.equal(adjustArtificerResource(character, "flashOfGenius", -1), true);
  assert.equal(genius.current, 3);
  assert.equal(adjustArtificerResource(character, "flashOfGenius", -1), true);
  assert.equal(adjustArtificerResource(character, "flashOfGenius", -1), true);
  assert.equal(adjustArtificerResource(character, "flashOfGenius", -1), true);
  assert.equal(adjustArtificerResource(character, "flashOfGenius", -1), true);
  assert.equal(genius.current, 0);
  assert.equal(adjustArtificerResource(character, "flashOfGenius", -1), true);
  assert.equal(genius.current, 0);
  assert.equal(adjustArtificerResource(character, "flashOfGenius", 1), true);
  assert.equal(genius.current, 1);
  assert.equal(adjustArtificerResource(character, "unknown", 1), false);
  assert.equal(adjustArtificerResource(character, "flashOfGenius", 2), false);

  character.spellcasting.slotsUsed = { 1: { used: 4 }, 2: { used: 2 } };
  character.combat.artificerResources.defensiveField.current = 0;
  restoreArtificerResources(character);
  assert.equal(genius.current, genius.max);
  assert.equal(
    character.combat.artificerResources.defensiveField.current,
    character.combat.artificerResources.defensiveField.max,
  );
  assert.deepEqual(character.spellcasting.slotsUsed, {});
});

test("K-06 Edvin rest matches common fields without Bard fields", () => {
  const previousWindow = globalThis.window;
  globalThis.window = {
    confirm: () => true,
    alert: () => {},
  };
  try {
    const handlers = createActionHandlers({ resetState() {} });
    const edvinLong = structuredClone(edvin);
    const aureliaLong = structuredClone(aurelia);
    aureliaLong.profile.level = 13;
    aureliaLong.combat.hitDice = { total: 13, remaining: 3 };
    edvinLong.combat.hitDice = { total: 13, remaining: 3 };
    edvinLong.combat.hp.current = 10;
    edvinLong.combat.hp.temp = 4;
    aureliaLong.combat.hp.current = 10;
    aureliaLong.combat.hp.temp = 4;
    handlers["long-rest"](edvinLong, null);
    handlers["long-rest"](aureliaLong, null);
    assert.equal(edvinLong.combat.hp.current, edvinLong.combat.hp.maxOverride);
    assert.equal(aureliaLong.combat.hp.current, getDerivedStats(aureliaLong).maxHitPoints);
    assert.equal(edvinLong.combat.hp.temp, aureliaLong.combat.hp.temp);
    assert.equal(edvinLong.combat.hitDice.remaining, aureliaLong.combat.hitDice.remaining);
    assert.equal(edvinLong.combat.artificerResources.flashOfGenius.current, 5);
    assert.equal(edvinLong.combat.artificerResources.defensiveField.current, 5);
    assert.equal(edvinLong.combat.artificerResources.spellStoringItem.current, 10);
    assert.deepEqual(edvinLong.spellcasting.slotsUsed, {});

    const shortEdvin = structuredClone(edvin);
    shortEdvin.combat.hitDice = { total: 13, remaining: 3 };
    shortEdvin.combat.hp.current = 10;
    shortEdvin.combat.hp.temp = 4;
    shortEdvin.combat.artificerResources.flashOfGenius.current = 2;
    shortEdvin.combat.artificerResources.defensiveField.current = 3;
    shortEdvin.combat.artificerResources.spellStoringItem.current = 4;
    shortEdvin.spellcasting.slotsUsed = { 1: { used: 2 } };
    const shortAurelia = structuredClone(aurelia);
    shortAurelia.profile.level = 13;
    shortAurelia.combat.hp.current = 10;
    shortAurelia.combat.hp.temp = 4;
    shortAurelia.combat.hitDice = { total: 13, remaining: 3 };
    const edvinKeysBefore = Object.keys(shortEdvin.combat).sort();
    const edvinBeforeUi = Object.keys(shortEdvin.ui).sort();
    const edvinResourcesBefore = structuredClone(shortEdvin.combat.artificerResources);
    const edvinSlotsBefore = structuredClone(shortEdvin.spellcasting.slotsUsed);
    handlers["short-rest"](shortEdvin, null);
    handlers["short-rest"](shortAurelia, null);
    assert.deepEqual(shortEdvin.combat.artificerResources, edvinResourcesBefore);
    assert.deepEqual(shortEdvin.spellcasting.slotsUsed, edvinSlotsBefore);
    assert.equal(shortEdvin.combat.hp.current, shortAurelia.combat.hp.current);
    assert.equal(shortEdvin.combat.hp.temp, shortAurelia.combat.hp.temp);
    assert.equal(shortEdvin.combat.hitDice.remaining, shortAurelia.combat.hitDice.remaining);
    assert.deepEqual(Object.keys(shortEdvin.combat).sort(), edvinKeysBefore);
    assert.deepEqual(Object.keys(shortEdvin.ui).sort(), edvinBeforeUi);
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test("Real action handlers apply common and Artificer rest effects", () => {
  const previousWindow = globalThis.window;
  globalThis.window = {
    confirm: () => true,
    alert: () => {},
  };
  try {
    const handlers = createActionHandlers({ resetState() {} });
    const longRestCharacter = structuredClone(edvin);
    longRestCharacter.combat.hp.current = 12;
    longRestCharacter.combat.hp.temp = 7;
    longRestCharacter.combat.hitDice.remaining = 3;
    longRestCharacter.combat.artificerResources.flashOfGenius.current = 1;
    longRestCharacter.combat.artificerResources.defensiveField.current = 2;
    longRestCharacter.combat.artificerResources.spellStoringItem.current = 3;
    longRestCharacter.spellcasting.slotsUsed = { 1: { used: 4 }, 2: { used: 3 } };
    handlers["long-rest"](longRestCharacter, null);
    assert.equal(longRestCharacter.combat.hp.current, longRestCharacter.combat.hp.maxOverride);
    assert.equal(longRestCharacter.combat.hp.temp, 0);
    assert.equal(longRestCharacter.combat.artificerResources.flashOfGenius.current, 5);
    assert.equal(longRestCharacter.combat.artificerResources.defensiveField.current, 5);
    assert.equal(longRestCharacter.combat.artificerResources.spellStoringItem.current, 10);
    assert.deepEqual(longRestCharacter.spellcasting.slotsUsed, {});

    const shortRestCharacter = structuredClone(edvin);
    shortRestCharacter.combat.artificerResources.flashOfGenius.current = 1;
    shortRestCharacter.combat.artificerResources.defensiveField.current = 2;
    shortRestCharacter.combat.artificerResources.spellStoringItem.current = 3;
    shortRestCharacter.spellcasting.slotsUsed = { 1: { used: 4 }, 2: { used: 3 } };
    const slotsBefore = structuredClone(shortRestCharacter.spellcasting.slotsUsed);
    handlers["short-rest"](shortRestCharacter, null);
    assert.equal(shortRestCharacter.combat.artificerResources.flashOfGenius.current, 1);
    assert.equal(shortRestCharacter.combat.artificerResources.defensiveField.current, 2);
    assert.equal(shortRestCharacter.combat.artificerResources.spellStoringItem.current, 3);
    assert.deepEqual(shortRestCharacter.spellcasting.slotsUsed, slotsBefore);
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test("Artificer rest helper restores only on long rest and leaves short rest unchanged", () => {
  const longRestCharacter = structuredClone(edvin);
  longRestCharacter.combat.artificerResources.flashOfGenius.current = 1;
  longRestCharacter.combat.artificerResources.defensiveField.current = 2;
  longRestCharacter.combat.artificerResources.spellStoringItem.current = 3;
  longRestCharacter.spellcasting.slotsUsed = { 1: { used: 4 }, 2: { used: 3 } };
  applyArtificerRest(longRestCharacter, "long");
  assert.equal(longRestCharacter.combat.artificerResources.flashOfGenius.current, 5);
  assert.equal(longRestCharacter.combat.artificerResources.defensiveField.current, 5);
  assert.equal(longRestCharacter.combat.artificerResources.spellStoringItem.current, 10);
  assert.deepEqual(longRestCharacter.spellcasting.slotsUsed, {});

  const shortRestCharacter = structuredClone(edvin);
  shortRestCharacter.combat.artificerResources.flashOfGenius.current = 1;
  shortRestCharacter.combat.artificerResources.defensiveField.current = 2;
  shortRestCharacter.combat.artificerResources.spellStoringItem.current = 3;
  shortRestCharacter.spellcasting.slotsUsed = { 1: { used: 4 }, 2: { used: 3 } };
  const slotsBefore = structuredClone(shortRestCharacter.spellcasting.slotsUsed);
  applyArtificerRest(shortRestCharacter, "short");
  assert.equal(shortRestCharacter.combat.artificerResources.flashOfGenius.current, 1);
  assert.equal(shortRestCharacter.combat.artificerResources.defensiveField.current, 2);
  assert.equal(shortRestCharacter.combat.artificerResources.spellStoringItem.current, 3);
  assert.deepEqual(shortRestCharacter.spellcasting.slotsUsed, slotsBefore);
});

test("Edvin spell IDs are in the runtime library and descriptor ruleset is validated", () => {
  assert.deepEqual(findMissingSpellIds(edvin), []);
  assert.deepEqual(ARTIFICER_SPELLS.map((spell) => spell.id), [
    "shocking-grasp-2014",
    "fire-bolt-2014",
    "catapult-2014",
    "expeditious-retreat-2014",
    "absorb-elements-2014",
    "haste-2014",
    "revivify-2014",
    "mordenkainens-faithful-hound-2014",
    "magic-missile-2014",
    "lightning-bolt-2014",
    "fire-shield-2014",
  ]);
  const descriptor = getCharacterDescriptor("edvin-kholt");
  assert.equal(descriptor.rulesetId, "artificer-armorer-2014");
  assert.equal(loadCharacterState(descriptor, {
    storage: {
      getItem: () => JSON.stringify({
        ...structuredClone(edvin),
        profile: { ...edvin.profile, rulesetId: "unknown-ruleset" },
      }),
    },
  }).reason, "Unsupported character ruleset: unknown-ruleset.");
});

test("openCharacterSession opens Edvin and new sheet controls stay shell-gated", async () => {
  const opened = openCharacterSession("edvin-kholt", () => ({ status: "missing" }));
  assert.equal(opened.status, "missing");
  assert.equal(opened.state.profile.id, "edvin-kholt");
  assert.equal(usesSheetShell("edvin-kholt", "sheet"), true);

  const index = await readFile(new URL("../../index.html", import.meta.url), "utf8");
  assert.match(index, /data-tab="infusions"/);
  assert.match(index, /data-panel="infusions"/);
  assert.match(index, /id="infusionsPanel"/);
  assert.match(index, /id="infusionsPanel"[\s\S]*?<\/article>/);
  assert.match(await readFile(new URL("../../tools/prepare-web.mjs", import.meta.url), "utf8"), /"data\/artificer-spells\.js"/);

  const app = await readFile(new URL("../../scripts/app.js", import.meta.url), "utf8");
  const actionHandlers = await readFile(new URL("../../scripts/action-handlers.js", import.meta.url), "utf8");
  assert.match(actionHandlers, /applyArtificerRest\(draft, "long"\)/);
});

test("Edvin profile, header and infusions render snapshots", () => {
  const character = structuredClone(edvin);
  const derived = getDerivedStats(character);
  const profile = renderArmorClassBreakdown(character, derived);
  assert.match(profile, /Класс доспеха: 25/);
  assert.match(profile, /Латный доспех<\/span><strong>\+18/);
  assert.match(profile, /Улучшенная защита \(доспех\)<\/span><strong>\+2/);
  assert.match(profile, /Улучшенная защита \(щит\)<\/span><strong>\+2/);
  assert.match(profile, /Кольцо защиты<\/span><strong>\+1/);
  assert.equal(character.profile.media, null);
  assert.equal(character.profile.name.trim().charAt(0).toLocaleUpperCase("ru-RU"), "Э");

  const hud = renderSaraHud(getSheetHudModel(character, derived), { presentation: "header" });
  assert.match(hud, /ХП<\/span><strong>133 \/ 133/);
  assert.match(hud, /Ячейки заклинаний<\/span><strong>1 круг: 4 \/ 4 · 2 круг: 3 \/ 3 · 3 круг: 3 \/ 3 · 4 круг: 1 \/ 1/);
  assert.match(hud, /Вспышка гениальности<\/span><strong>5 \/ 5/);
  assert.match(hud, /Защитное поле<\/span><strong>5 \/ 5/);

  const infusions = renderInfusionsPanel(character);
  assert.doesNotMatch(infusions, /\sstyle=/);
  assert.doesNotMatch(infusions, /data-artificer-delta/);
  const classResources = getClassResources("artificer", character, derived);
  assert.equal(classResources.length, 3);
  assert.equal(classResources.every((resource) => resource.control?.deltaAttribute === "data-artificer-delta"), true);
  assert.match(infusions, /Предметов<\/span><strong>5 из 6/);
  assert.match(infusions, /Настроек<\/span><strong>3 из 4/);
  for (const phrase of [
    "Улучшенная защита +2 КД",
    "Сапоги извилистого пути",
    "Шлем бдительности",
    "Улучшенное оружие +2",
    "Настройка:</strong> Да",
    "Настройка:</strong> Нет",
  ]) {
    assert.ok(infusions.includes(phrase), `missing Edvin infusion snapshot text: ${phrase}`);
  }
  assert.equal(renderInfusionsPanel({
    ...character,
    profile: { ...character.profile, id: "aurelia" },
  }), "");
});
