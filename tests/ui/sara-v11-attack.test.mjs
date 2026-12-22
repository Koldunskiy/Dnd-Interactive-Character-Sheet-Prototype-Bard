import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sara } from "../../data/sara.js";
import { renderAttackWorkspace } from "../../scripts/render/render-attack-workspace.js";
import { MONK_TECHNIQUE_BY_ID } from "../../data/monk-techniques.js";
import {
  getDefaultStrikePaymentMode,
  resolveStrikePaymentMode,
} from "../../scripts/workspace/technique-payment.js";

function attackSession(firstD20) {
  const key = "attack-input:test";
  return {
    workspaceType: "attack",
    currentStep: "attack-input",
    currentStepKey: key,
    sequenceKind: "attack-action",
    sequenceId: "sequence-test",
    attackId: "attack-test",
    rawInputsByStep: {
      [key]: { profileId: "unarmed", rollMode: "normal", firstD20, secondD20: "" },
    },
  };
}

test("WP-C natural 20 and 1 use critical and miss presentation", () => {
  for (const [roll, label, button] of [
    ["20", "КРИТ", "Критическое попадание"],
    ["1", "ПРОМАХ", "Промах"],
  ]) {
    const view = renderAttackWorkspace(attackSession(roll), structuredClone(sara));
    assert.match(view.body, new RegExp(label));
    assert.match(view.footer, new RegExp(button));
  }
  const normal = renderAttackWorkspace(attackSession("14"), structuredClone(sara));
  assert.match(normal.body, /data-attack-total/);
  assert.match(normal.body, /data-attack-formula/);
  assert.doesNotMatch(normal.body, />КРИТ<|>ПРОМАХ</);
});

test("WP-C damage and series totals keep output hooks", () => {
  const state = structuredClone(sara);
  const key = "damage-input:test";
  const attack = {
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
  const view = renderAttackWorkspace({
    workspaceType: "attack",
    currentStep: "damage-input",
    currentStepKey: key,
    sequenceId: "sequence-test",
    attackId: "attack-damage-test",
    rawInputsByStep: { [key]: { damage1: "3" } },
    selectedDamage: { attack },
  }, state);
  assert.match(view.body, /Попадание: к20 14/);
  const draft = renderAttackWorkspace({
    workspaceType: "attack",
    currentStep: "damage-input",
    currentStepKey: key,
    rawInputsByStep: { [key]: {} },
    selectedDamage: { attack: { ...attack, rawD20Rolls: [] } },
    pendingAttackIntent: {},
  }, state);
  assert.match(draft.body, /Атака сохранится вместе с уроном/);
  assert.doesNotMatch(draft.body, /итог атаки недоступен/);
  assert.match(view.body, /Урон удара/);
  assert.match(view.body, /data-damage-total/);
  assert.match(view.body, /data-damage-formula/);
});

test("WP-C strike choices show SL, save ability, practiced reasons and no undefined", () => {
  const state = structuredClone(sara);
  state.combat.practiced.current = 0;
  state.combat.practiced.maximum = 3;
  state.monk.selectedTechniqueIds = [
    "ll-monk:empowered-strike",
    "ll-monk:stunning-strike",
  ];
  state.monk.combatAssistant = { activeSequences: [{
    id: "sequence-strike",
    kind: "attack-action",
    status: "open",
    maximumAttacks: 1,
    turnMarker: 1,
    resolvedAttacks: [{
      id: "attack-strike",
      slotNumber: 1,
      hitResult: "hit",
      damageStatus: "recorded",
      profileId: "unarmed",
      profileSnapshot: { attackKind: "weapon", melee: true, martialArtsEligible: true },
    }],
  }]};
  const key = "strike-input:attack-strike";
  const view = renderAttackWorkspace({
    workspaceType: "attack",
    currentStep: "strike-input",
    currentStepKey: key,
    sequenceId: "sequence-strike",
    attackId: "attack-strike",
    strikeParent: { sequenceId: "sequence-strike", attackId: "attack-strike" },
    capabilities: { canContinueSequence: false },
    rawInputsByStep: { [key]: { techniqueId: "ll-monk:empowered-strike", paymentMode: "ki" } },
  }, state);
  assert.match(view.body, /Отработанные удары 0\/3/);
  assert.match(view.body, /Отработанные удары|отработанного применения/);
  assert.match(view.body, /СЛ \d+/);
  assert.match(view.body, /Сила|Телосложение|Мудрость/);
  assert.doesNotMatch(view.body, /undefined|null|NaN/);

  const css = readFileSync(new URL("../../styles/sara-ux-v11-attack.css", import.meta.url), "utf8");
  assert.match(css, /^body\.sara-ux\.sara-ux\.sara-ux\.sx-v11/m);
  assert.doesNotMatch(css, /var\(--(?:bg|card|card2|line|text|muted|gold|gold2|wine|wine2|ok|bad)\)|#[0-9a-f]{3,8}/i);
});

test("WP-F practiced strike payment defaults and negative guards", () => {
  const technique = MONK_TECHNIQUE_BY_ID.get("ll-monk:stunning-strike");
  const state = structuredClone(sara);
  state.battleConsole = { current: { phase: "own-turn" } };
  const base = {
    state,
    sequence: { kind: "attack-action" },
    attack: { profileId: "unarmed" },
    technique,
  };

  assert.equal(getDefaultStrikePaymentMode(base), "practiced");
  assert.equal(getDefaultStrikePaymentMode({
    ...base,
    technique: MONK_TECHNIQUE_BY_ID.get("ll-monk:crushing-strike"),
  }), "ki");
  assert.equal(getDefaultStrikePaymentMode({
    ...base,
    attack: { profileId: "weapon" },
  }), "ki");

  const reaction = { ...base, sequence: { kind: "reaction-unarmed" } };
  assert.equal(getDefaultStrikePaymentMode(reaction), "ki");

  const projectile = { ...base, sequence: { kind: "returned-projectile" } };
  assert.equal(getDefaultStrikePaymentMode(projectile), "ki");

  const zero = structuredClone(base);
  zero.state.combat.practiced.current = 0;
  assert.equal(getDefaultStrikePaymentMode(zero), "ki");

  const used = structuredClone(base);
  used.state.monk.techniqueRuntime.practicedUsedThisTurn = true;
  assert.equal(getDefaultStrikePaymentMode(used), "ki");

  const waiting = structuredClone(base);
  waiting.state.battleConsole = { current: { phase: "waiting" } };
  assert.equal(getDefaultStrikePaymentMode(waiting), "ki");

  const outside = structuredClone(base);
  outside.state.battleConsole = {};
  assert.equal(getDefaultStrikePaymentMode(outside), "ki");

  for (const invalid of [undefined, null, "unknown", -1]) {
    const invalidRemainder = structuredClone(base);
    if (invalid === undefined) {
      delete invalidRemainder.state.combat.practiced.current;
    } else {
      invalidRemainder.state.combat.practiced.current = invalid;
    }
    assert.equal(getDefaultStrikePaymentMode(invalidRemainder), "ki");
  }

  const unsuitable = {
    ...base,
    technique: MONK_TECHNIQUE_BY_ID.get("ll-monk:indomitable-spirit"),
  };
  assert.equal(getDefaultStrikePaymentMode(unsuitable), "ki");

  assert.equal(resolveStrikePaymentMode({
    ...base,
    paymentModeExplicit: true,
    manualPaymentMode: "ki",
  }), "ki");
  assert.equal(resolveStrikePaymentMode({
    ...base,
    paymentModeExplicit: false,
  }), "practiced");
});
