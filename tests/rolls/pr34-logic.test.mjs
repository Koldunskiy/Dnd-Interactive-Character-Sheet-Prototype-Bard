import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sara } from "../../data/sara.js";
import { character as aurelia } from "../../data/character.js";
import { edvin } from "../../data/edvin.js";
import { CHARACTER_DESCRIPTORS } from "../../scripts/characters.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import { getSaraRollBreakdown } from "../../scripts/rolls/providers/sara-roll-breakdown.js";
import { calculateCharacterRoll } from "../../scripts/rolls/character-roll.js";
import { renderCommandWorkspace } from "../../scripts/render/render-command-workspace.js";
import { renderAttackWorkspace } from "../../scripts/render/render-attack-workspace.js";
import { renderSpells } from "../../scripts/render/render-spells.js";

const read = (path) => readFileSync(path, "utf8");
const formatSigned = (value) => (value >= 0 ? `+${value}` : `${value}`);

test("bard ability checks match the sheet and include Jack of All Trades only when active", () => {
  const bard = structuredClone(CHARACTER_DESCRIPTORS.aurelia.defaults);
  const input = { kind: "ability-check", rollMode: "normal", firstD20: "10" };
  const check = () => calculateCharacterRoll(input, getSaraRollBreakdown(bard, input.kind, "strength"));
  const roll = check();
  assert.equal(roll.totalModifier, getDerivedStats(bard).abilityChecks.strength);
  assert.deepEqual(roll.modifierSnapshot.map(({ id, value }) => [id, value]), [
    ["ability-modifier", -1], ["jack-of-all-trades", 2],
  ]);
  assert.equal(roll.total, 11);

  bard.ui.rulesOverrides = { disableJackOfAllTrades: true };
  const withoutBonus = check();
  assert.equal(withoutBonus.modifierSnapshot.length, 1);
  assert.equal(withoutBonus.total, 9);
});

test("checks without Jack of All Trades and all saving throws keep their modifiers", () => {
  const monk = structuredClone(sara);
  const monkDerived = getDerivedStats(monk);
  for (const id of ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"]) {
    const breakdown = getSaraRollBreakdown(monk, "ability-check", id);
    assert.equal(breakdown.totalModifier, monkDerived.abilityModifiers[id], id);
    assert.equal(breakdown.sources.length, 1, id);
  }
  const bard = structuredClone(CHARACTER_DESCRIPTORS.aurelia.defaults);
  const bardDerived = getDerivedStats(bard);
  for (const id of ["strength", "dexterity", "charisma"]) {
    const save = getSaraRollBreakdown(bard, "saving-throw", id);
    assert.equal(save.totalModifier, bardDerived.savingThrows[id], id);
    const sum = save.sources.reduce((total, source) => total + source.value, 0);
    assert.equal(sum, save.totalModifier, id);
  }
  const strength = getSaraRollBreakdown(bard, "ability-check", "strength");
  assert.equal(strength.sources.reduce((total, source) => total + source.value, 0), strength.totalModifier);
});

function rollSession(extra = {}) {
  return {
    scenarioId: "character-roll",
    currentStep: "command-input",
    currentStepKey: "command-input:character-roll",
    rawInputsByStep: {
      "command-input:character-roll": {
        kind: "ability-check", id: "strength", rollMode: "normal", firstD20: "10", ...extra,
      },
    },
    command: { titleRu: "Проверка или спасбросок" },
  };
}

test("the roll form lists the Jack of All Trades source for bard ability checks only", () => {
  const bard = structuredClone(CHARACTER_DESCRIPTORS.aurelia.defaults);
  const view = renderCommandWorkspace(rollSession(), bard);
  assert.match(view.body, /<div class="roll-modifiers"><span>Сила <b>−1<\/b><\/span><span>Мастер на все руки <b>\+2<\/b><\/span><\/div>/);
  const save = renderCommandWorkspace(rollSession({ kind: "saving-throw" }), structuredClone(bard));
  assert.doesNotMatch(save.body, /<div class="roll-modifiers">/);
  const disabled = structuredClone(bard);
  disabled.ui.rulesOverrides = { disableJackOfAllTrades: true };
  assert.doesNotMatch(renderCommandWorkspace(rollSession(), disabled).body, /<div class="roll-modifiers">/);
  const monk = renderCommandWorkspace(rollSession(), structuredClone(sara));
  assert.doesNotMatch(monk.body, /<div class="roll-modifiers">/);
});

test("Aurelia spell check uses Charisma", () => {
  const derived = getDerivedStats(aurelia);
  assert.equal(derived.spellStats.spellcastingAbility, "charisma");
  const root = { innerHTML: "" };
  renderSpells(root, structuredClone(aurelia), derived);
  assert.ok(root.innerHTML.includes(`Проверка магии: ${formatSigned(derived.abilityChecks.charisma)}`));
});

test("Edvin spell check uses Intelligence", () => {
  const derived = getDerivedStats(edvin);
  assert.equal(derived.spellStats.spellcastingAbility, "intelligence");
  assert.notEqual(derived.abilityChecks.intelligence, derived.abilityChecks.charisma);
  const root = { innerHTML: "" };
  renderSpells(root, structuredClone(edvin), derived);
  assert.ok(root.innerHTML.includes(`Проверка магии: ${formatSigned(derived.abilityChecks.intelligence)}`));
});

const damageAttack = {
  id: "attack-damage-test",
  slotNumber: 1,
  hitResult: "hit",
  critical: false,
  damageStatus: "awaiting-damage",
  rawD20Rolls: ["14"],
  attackTotal: 25,
  attackBonusSnapshot: 11,
  profileSnapshot: {
    damageDice: "1d8",
    damageModifier: 6,
    damageSides: 8,
    damageModifierSnapshot: 6,
  },
};

function damageSession(extra = {}) {
  const key = "damage-input:test";
  return {
    workspaceType: "attack",
    currentStep: "damage-input",
    currentStepKey: key,
    sequenceId: "sequence-test",
    attackId: "attack-damage-test",
    rawInputsByStep: { [key]: {} },
    selectedDamage: { attack: damageAttack },
    ...extra,
  };
}

test("damage form keeps the recorded attack formula", () => {
  const view = renderAttackWorkspace(damageSession(), structuredClone(sara));
  assert.match(view.body, /Попадание: к20 14/);
  assert.doesNotMatch(view.body, /Атака сохранится вместе с уроном/);
});

test("damage form for an unrecorded attack says it is saved together with the damage", () => {
  const view = renderAttackWorkspace(damageSession({
    selectedDamage: { attack: { ...damageAttack, rawD20Rolls: [] } },
    pendingAttackIntent: {},
  }), structuredClone(sara));
  assert.match(view.body, /<p class="workspace-damage-origin">Атака сохранится вместе с уроном\.<\/p>/);
  assert.doesNotMatch(view.body, /Попадание:/);
});

test("the HUD label is not tied to one character", () => {
  assert.match(read("scripts/render/sara-hud.js"), /aria-label="Показатели персонажа"/);
  assert.doesNotMatch(read("scripts/render/sara-hud.js"), /Показатели Сары/);
  for (const path of [
    "tests/snapshots/aurelia/head.html",
    "tests/snapshots/sara/header-hud.normal.html",
    "tests/snapshots/sara/melee-console.normal.html",
  ]) {
    assert.doesNotMatch(read(path), /Показатели Сары/, path);
    assert.match(read(path), /aria-label="Показатели персонажа"/, path);
  }
});

test("styles: roll modifier breakdown uses the theme tokens", () => {
  const css = read("styles/sara-ux-v11-commands.css");
  const prefix = "body.sara-ux.sara-ux.sara-ux.sx-v11";
  const block = (selector) => {
    const start = css.indexOf(`${selector} {`);
    assert.ok(start >= 0, `missing rule: ${selector}`);
    return css.slice(start).match(/\{([^}]*)\}/)[1];
  };
  const main = block(`${prefix} .roll-modifiers`);
  assert.match(main, /display:\s*flex;/);
  assert.match(main, /flex-wrap:\s*wrap;/);
  assert.match(main, /border-left:\s*2px solid var\(--sx-accent\);/);
  assert.match(main, /background:\s*var\(--sx-card2\);/);
  assert.match(block(`${prefix} .roll-modifiers b`), /color:\s*var\(--sx-accent2\);/);
});
