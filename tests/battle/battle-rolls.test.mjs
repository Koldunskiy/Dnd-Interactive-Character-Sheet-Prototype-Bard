import test from "node:test";
import assert from "node:assert/strict";
import { sara } from "../../data/sara.js";
import { CHARACTER_DESCRIPTORS } from "../../scripts/characters.js";
import { mergeCharacterState } from "../../scripts/storage.js";
import {
  beginOwnTurn,
  correctInitiative,
  endBattle,
  endOwnTurn,
  pauseBattle,
  resumeBattle,
  startBattle,
} from "../../scripts/battle/transitions.js";
import { getSaraRollBreakdown } from "../../scripts/rolls/providers/sara-roll-breakdown.js";
import { calculateCharacterRoll } from "../../scripts/rolls/character-roll.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import { bindBattleConsole, renderBattleConsole } from "../../scripts/render/render-battle-console.js";
import { dispatchSceneUi } from "../../scripts/battle/scene-ui-state.js";
import { getSaraBattleCommandRegistry } from "../../scripts/battle/command-registry.js";
import {
  amendCharacterRoll,
  correctCharacterRollOutcome,
  recordCharacterRoll,
  resolveCharacterRollConsequence,
} from "../../scripts/rolls/roll-commands.js";
import {
  getSessionContext,
  getState,
  openCharacterSession,
  updateState,
} from "../../scripts/state.js";
import {
  recordAttackDamage,
  recordAttackOutcome,
  recordBasicSaraAction,
  startAttackSequence,
} from "../../scripts/actions/combat-actions.js";
import { executeBattleCommand } from "../../scripts/battle/battle-commands.js";
import { setSaraUxV12 } from "../../scripts/render/shared/sara-ux-flag.js";

const cloneSara = () => structuredClone(sara);

test("battle initiative uses current Dexterity and keeps the scene in waiting", () => {
  const character = cloneSara();
  character.ui.turn.actionUsed = true;
  character.ui.turn.bonusActionUsed = true;
  character.ui.turn.reactionUsed = true;
  character.combat.ki.current = 5;

  assert.equal(startBattle(character, { rawD20: "" }).ok, false);
  const started = startBattle(character, { rawD20: "14" }, { id: "battle-test" });
  assert.equal(started.ok, true);
  assert.equal(started.initiative.total, 19);
  assert.deepEqual(started.initiative.sources, [
    { id: "dexterity", label: "Ловкость", value: 5 },
  ]);
  assert.equal(character.battleConsole.current.phase, "waiting");
  assert.equal(character.ui.turn.actionUsed, true);
  assert.equal(character.combat.ki.current, 5);
  assert.equal(beginOwnTurn(character, { id: "turn-test" }).ok, true);
  assert.equal(character.ui.turn.actionUsed, false);
  assert.equal(character.ui.turn.bonusActionUsed, false);
  assert.equal(character.ui.turn.reactionUsed, false);
  assert.equal(character.combat.ki.current, 6);
  assert.equal(beginOwnTurn(character).ok, false);
});

test("battle pause, resume, correction, and end do not restore resources", () => {
  const character = cloneSara();
  character.combat.ki.current = 4;
  startBattle(character, { rawD20: "14" }, { id: "battle-test" });
  assert.equal(correctInitiative(character, { rawD20: "10" }).initiative.total, 15);
  beginOwnTurn(character, { id: "turn-test" });
  character.ui.turn.reactionUsed = true;
  assert.equal(pauseBattle(character).ok, true);
  assert.equal(character.battleConsole.current.phaseBeforePause, "own-turn");
  assert.equal(resumeBattle(character).ok, true);
  assert.equal(character.battleConsole.current.phase, "own-turn");
  assert.equal(endOwnTurn(character).ok, true);
  assert.equal(character.ui.turn.reactionUsed, true);
  assert.equal(character.battleConsole.current.phase, "waiting");
  assert.equal(endBattle(character).ok, true);
  assert.equal(character.battleConsole.current, null);
  assert.equal(character.battleConsole.history.at(-1).endedReason, "manual");
  assert.equal(character.combat.ki.current, 5);
});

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

test("general checks and saves use provider breakdowns and strict physical dice", () => {
  const character = cloneSara();
  const athletics = getSaraRollBreakdown(character, "ability-check", "athletics");
  const roll = calculateCharacterRoll({
    kind: "ability-check",
    rollMode: "advantage",
    firstD20: "8",
    secondD20: "16",
    dc: "18",
    advantageReason: "Высокая точка обзора",
  }, athletics);
  assert.equal(roll.ok, true);
  assert.equal(roll.rawD20Rolls.length, 2);
  assert.equal(roll.chosenD20, 16);
  assert.equal(roll.dcResult, roll.total >= 18);
  assert.equal(calculateCharacterRoll({
    kind: "saving-throw",
    rollMode: "normal",
    firstD20: "",
  }, getSaraRollBreakdown(character, "saving-throw", "wisdom")).ok, false);
  assert.equal(calculateCharacterRoll({
    kind: "saving-throw",
    rollMode: "normal",
    firstD20: "12",
    spellSaveSource: true,
  }, getSaraRollBreakdown(character, "saving-throw", "wisdom")).ok, false);
});

test("optional battle and roll metadata merge without a schema-version bump", () => {
  const descriptor = CHARACTER_DESCRIPTORS["sara-velaris"];
  const persisted = cloneSara();
  delete persisted.battleConsole;
  delete persisted.characterRolls;
  const merged = mergeCharacterState(descriptor.defaults, persisted);
  assert.equal(merged.schemaVersion, 1);
  assert.equal(merged.battleConsole, undefined);
  assert.equal(merged.characterRolls, undefined);
});

test("Mantle and Indomitable Spirit amendments pay Ki and update only the recorded roll", () => {
  openCharacterSession("sara-velaris", () => ({ status: "missing" }));
  const startingKi = getState().combat.ki.current;
  const persuasion = recordCharacterRoll({
    kind: "ability-check", id: "persuasion", rollMode: "normal", firstD20: "3", dc: "15",
  });
  assert.equal(persuasion.status, "applied");
  const mantle = amendCharacterRoll(persuasion.record.id, "ll-monk:mantle-of-courtesy");
  assert.equal(mantle.status, "applied");
  assert.equal(mantle.record.chosenD20, 13);
  assert.equal(mantle.record.total, 13 + mantle.record.totalModifier);
  assert.equal(mantle.record.appliedAmendments.length, 1);
  assert.equal(getState().combat.ki.current, startingKi - 1);

  const athletics = recordCharacterRoll({
    kind: "ability-check", id: "athletics", rollMode: "normal", firstD20: "5",
  });
  const priorTotal = athletics.record.total;
  const spirit = amendCharacterRoll(athletics.record.id, "ll-monk:indomitable-spirit");
  assert.equal(spirit.status, "applied");
  assert.equal(spirit.record.total, priorTotal + 4);
  assert.equal(getState().combat.ki.current, startingKi - 2);
});

test("Mantle is unavailable when the selected d20 is at least the monk level", () => {
  openCharacterSession("sara-velaris", () => ({ status: "missing" }));
  const startingKi = getState().combat.ki.current;
  const persuasion = recordCharacterRoll({
    kind: "ability-check", id: "persuasion", rollMode: "normal", firstD20: "13", dc: "15",
  });
  assert.equal(persuasion.status, "applied");
  const mantle = amendCharacterRoll(persuasion.record.id, "ll-monk:mantle-of-courtesy");
  assert.equal(mantle.status, "unchanged");
  assert.equal(getState().combat.ki.current, startingKi);
});

test("attack damage uses the profile snapshot from the recorded physical attack", () => {
  openCharacterSession("sara-velaris", () => ({ status: "missing" }));
  const started = startAttackSequence(getSessionContext(), {
    kind: "attack-action",
    sequenceId: "snapshot-sequence",
  }, "snapshot-start");
  assert.equal(started.status, "applied");
  const attack = recordAttackOutcome(
    getSessionContext(),
    "snapshot-sequence",
    "snapshot-attack",
    {
      kind: "attack-action",
      profileId: "unarmed",
      rollMode: "normal",
      firstD20: "10",
      targetArmorClass: "10",
    },
    "snapshot-attempt",
  );
  assert.equal(attack.status, "applied");
  const recordedAttack = getState().monk.combatAssistant.activeSequences[0].resolvedAttacks[0];
  assert.equal(recordedAttack.attackTotal, 21);
  assert.equal(recordedAttack.critical, false);
  updateState((draft) => {
    draft.abilities.dexterity = 18;
    return draft;
  });
  const damage = recordAttackDamage(
    getSessionContext(),
    "snapshot-sequence",
    "snapshot-attack",
    ["3"],
    "snapshot-damage",
  );
  assert.equal(damage.status, "applied");
  assert.equal(
    getState().monk.combatAssistant.activeSequences[0]
      .resolvedAttacks[0].damageTotalBeforeTargetModifiers,
    9,
  );
});

test("martialArtsBonusEnabled is set only by dash/disengage or martial attack", () => {
  openCharacterSession("sara-velaris", () => ({ status: "missing" }));
  executeBattleCommand("start-battle", { rawD20: "10" });
  beginOwnTurn(getState(), { id: "ma-test-turn" });

  assert.equal(recordBasicSaraAction(
    getSessionContext(), "dash", "ma-dash",
  ).status, "applied");
  assert.equal(getState().ui.turn.martialArtsBonusEnabled, true);

  endOwnTurn(getState());
  beginOwnTurn(getState(), { id: "ma-clear-turn" });
  assert.equal(recordBasicSaraAction(
    getSessionContext(), "disengage", "ma-disengage",
  ).status, "applied");
  assert.equal(getState().ui.turn.martialArtsBonusEnabled, true);

  endOwnTurn(getState());
  beginOwnTurn(getState(), { id: "ma-other-turn" });
  const invalid = recordBasicSaraAction(
    getSessionContext(), "patient-defense", "ma-other",
  );
  assert.equal(invalid.status, "rejected");
  assert.equal(getState().ui.turn.martialArtsBonusEnabled, undefined);
});

test("Flurry is unavailable while waiting and atomically pays before its attacks", () => {
  openCharacterSession("sara-velaris", () => ({ status: "missing" }));
  const kiBefore = getState().combat.ki.current;
  assert.equal(executeBattleCommand("start-battle", { rawD20: "14" }).status, "applied");
  assert.notEqual(startAttackSequence(getSessionContext(), {
    kind: "flurry", sequenceId: "waiting-flurry", confirmed: true,
  }, "waiting-flurry-op").status, "applied");
  assert.equal(getState().combat.ki.current, kiBefore);

  assert.equal(executeBattleCommand("begin-own-turn").status, "applied");
  const flurry = startAttackSequence(getSessionContext(), {
    kind: "flurry", sequenceId: "turn-flurry", confirmed: true,
  }, "turn-flurry-op");
  assert.equal(flurry.status, "applied");
  assert.equal(getState().combat.ki.current, kiBefore - 1);
  assert.equal(getState().ui.turn.bonusActionUsed, true);
  assert.equal(getState().ui.turn.actionUsed, false);
  const miss = recordAttackOutcome(
    getSessionContext(),
    "turn-flurry",
    "turn-flurry:1",
    { kind: "flurry", profileId: "unarmed", rollMode: "normal", firstD20: "1" },
    "turn-flurry-attack",
  );
  assert.equal(miss.status, "applied");
  assert.equal(getState().monk.combatAssistant.activeSequences[0]
    .resolvedAttacks[0].hitResult, "miss");
  assert.equal(executeBattleCommand("end-own-turn").status, "applied");
  assert.equal(getState().monk.combatAssistant.activeSequences[0].status, "abandoned");
  assert.equal(getState().combat.ki.current, kiBefore - 1);
});

test("the phase hub keeps turn actions hidden while waiting and exposes turn resources on own turn", () => {
  const character = cloneSara();
  startBattle(character, { rawD20: "14" }, { id: "render-battle" });
  character.monk.combatAssistant = {
    activeSequences: [{ resolvedAttacks: [{ damageStatus: "awaiting-damage" }] }],
    pendingApplications: [{ targetOutcome: "unknown" }],
    recentlyCompletedSummaries: [{ kind: "regeneration", dieResult: 4, usefulHealing: 3 }],
  };
  let markup = renderBattleConsole(character);
  assert.match(markup, /data-player-scene-phase="waiting"/);
  assert.match(markup, /Ожидание своего хода/);
  assert.doesNotMatch(markup, /Требует внимания|Обязательные последствия|Ожидается ответ/);
  assert.match(markup, /data-battle-command="begin-own-turn"/);
  assert.doesNotMatch(markup, /data-battle-command-open="(?:flurry|normal-attack)"/);

  beginOwnTurn(character, { id: "render-turn" });
  markup = renderBattleConsole(character);
  assert.match(markup, /data-player-scene-phase="own-turn"/);
  assert.equal((markup.match(/data-battle-command-open="normal-attack"/g) ?? []).length, 1);
  const attackCard = markup.match(/<button\b[^>]*data-battle-command-open="normal-attack"[^>]*>[\s\S]*?<\/button>/)?.[0];
  assert.ok(attackCard);
  assert.match(attackCard, /<svg\b[^>]*aria-hidden="true"/);
  assert.match(attackCard, /<strong>Атаковать<\/strong>/);
  assert.doesNotMatch(attackCard.slice(attackCard.indexOf(">") + 1), /<button\b/);
  assert.match(markup, /<h2>Действие/);
  assert.match(markup, /<h2>Бонусное/);
  assert.doesNotMatch(markup, /<h2>События/);
  assert.match(markup, /Атаковать/);
  assert.match(markup, /battle-command-row/);
  assert.match(markup, /По мне атакуют/);
  assert.doesNotMatch(markup, /Провоцированная атака/);
  assert.match(markup, /data-battle-roll-shortcut="all"/);
  assert.doesNotMatch(markup, /data-battle-menu="action"/);
  assert.doesNotMatch(markup, /data-battle-menu="bonus"/);
  assert.match(markup, /data-battle-command-open="flurry"/);
  assert.match(markup, /data-battle-command="end-own-turn"/);
  const root = {};
  const owner = { characterId: "sara-velaris", sessionGeneration: 1 };
  const menu = dispatchSceneUi(root, owner, "render-turn", {
    type: "set-panel", panel: "bonus",
  });
  markup = renderBattleConsole(character, menu);
  assert.match(markup, /data-battle-command-open="flurry"/);
  assert.equal(getSaraBattleCommandRegistry(character)
    .find((entry) => entry.id === "flurry").availability.enabled, true);

  character.battleConsole.current.phase = "waiting";
  character.ui.turn.reactionUsed = true;
  const incoming = dispatchSceneUi({}, owner, "render-turn", {
    type: "set-panel", panel: "incoming",
  });
  markup = renderBattleConsole(character, incoming);
  assert.doesNotMatch(markup, /data-battle-command-open="incoming-damage"/);
});

test("D-02 no-flag quick tabs keep legacy markup and 18 SKILL_ID_META order", () => {
  setSaraUxV12(false);
  const markup = renderBattleConsole(cloneSara());
  assert.match(markup, /outside-quick-tabs" role="tablist" aria-label="Тип быстрой проверки"/);
  assert.equal((markup.match(/role="tab"/g) ?? []).length, 3);
  assert.match(markup, /role="tab" aria-selected="true"/);
  assert.doesNotMatch(markup, /outside-quick-tabs[\s\S]*?tabindex=/);
  assert.doesNotMatch(markup, /role="tabpanel"/);
  assert.doesNotMatch(markup, /saraQuick(?:Skills|Abilities|Saves)(?:Tab|Panel)/);
  assert.doesNotMatch(markup, /aria-controls="saraQuick/);
  assert.doesNotMatch(markup, /outside-skill-toggle/);
  assert.equal((markup.match(/data-battle-roll-shortcut=/g) ?? []).length, 31);
  setSaraUxV12(true);
  const v12 = renderBattleConsole(cloneSara());
  assert.match(v12, /id="saraQuickSkillsTab"/);
  assert.match(v12, /<div[^>]*id="saraQuickSkillsPanel"[^>]*role="tabpanel"/);
  assert.equal((v12.match(/data-battle-roll-shortcut=/g) ?? []).length, 31);
  const quickTabs = v12.match(/<div class="outside-quick-tabs"[\s\S]*?<\/div>/)?.[0] ?? "";
  assert.doesNotMatch(quickTabs, /tabindex=/);
  const skillPanel = v12.match(/<div class="outside-quick-rolls__strip" id="saraQuickSkillsPanel"[^>]*>([\s\S]*?)<\/div>\s*<div class="outside-quick-rolls__strip" id="saraQuickAbilitiesPanel"/)?.[1] ?? "";
  assert.equal((skillPanel.match(/class="outside-skill-chip"/g) ?? []).length, 18);
  assert.equal((skillPanel.match(/ hidden/g) ?? []).length, 10);
  assert.match(skillPanel, /data-sara-quick-skills-toggle[\s\S]*aria-controls="saraQuickSkillsPanel"/);
  setSaraUxV12(false);
});

test("C-07 quick-check tab click updates selected and panel hidden in both modes", () => {
  const previousElement = globalThis.Element;
  class FakeElement {}
  globalThis.Element = FakeElement;
  try {
    for (const enabled of [false, true]) {
      setSaraUxV12(enabled);
      let listener;
      const tabs = ["skills", "abilities", "saves"].map((id, index) => ({
        dataset: { quickCheckTab: id },
        attrs: { "aria-selected": index === 0 ? "true" : "false" },
        setAttribute(name, value) { this.attrs[name] = String(value); },
      }));
      const panels = ["skills", "abilities", "saves"].map((id, index) => ({
        dataset: { quickCheckPanel: id },
        hidden: index !== 0,
      }));
      const target = Object.assign(new FakeElement(), {
        dataset: { quickCheckTab: "abilities" },
        closest: (selector) => selector === "[data-quick-check-tab]" ? tabs[1] : null,
      });
      const root = {
        dataset: {},
        addEventListener(type, handler) { if (type === "click") listener = handler; },
        contains() { return true; },
        querySelector() { return null; },
        querySelectorAll(selector) {
          if (selector === "[data-quick-check-tab]") return tabs;
          if (selector === "[data-quick-check-panel]") return panels;
          return [];
        },
      };
      bindBattleConsole(root);
      listener({ target });
      assert.equal(tabs[0].attrs["aria-selected"], "false");
      assert.equal(tabs[1].attrs["aria-selected"], "true");
      assert.equal(tabs[2].attrs["aria-selected"], "false");
      assert.equal(panels[0].hidden, true);
      assert.equal(panels[1].hidden, false);
      assert.equal(panels[2].hidden, true);
    }
  } finally {
    setSaraUxV12(false);
    if (previousElement === undefined) delete globalThis.Element;
    else globalThis.Element = previousElement;
  }
});

test("home action cards keep distinct phase routes and valid button-only interaction", () => {
  const outsideMarkup = renderBattleConsole(cloneSara());
  assert.equal((outsideMarkup.match(/data-battle-roll-shortcut=/g) ?? []).length, 31);
  assert.equal((outsideMarkup.match(/data-battle-roll-entry="quick"/g) ?? []).length, 31);
  assert.match(outsideMarkup, /outside-skill-chip[\s\S]*?(?:Восприятие|Проницательность|Скрытность|Акробатика|Атлетика|Обман)/);
  assert.doesNotMatch(outsideMarkup, /data-roll-preset=/);
  assert.doesNotMatch(outsideMarkup, /<strong>Спасбросок<\/strong>|<strong>Проверка<\/strong>/);
  assert.doesNotMatch(outsideMarkup, /data-battle-navigate="inventory"/);
  assert.doesNotMatch(outsideMarkup, /data-battle-navigate="techniques"/);
  assert.doesNotMatch(outsideMarkup, /data-battle-command-open="completed-rest"/);
  assert.doesNotMatch(outsideMarkup, /data-battle-scene-action="saved-records"/);

  const waiting = cloneSara();
  assert.equal(startBattle(waiting, { rawD20: "12" }).ok, true);
  const waitingMarkup = renderBattleConsole(waiting);
  assert.match(waitingMarkup, /data-battle-menu="incoming"/);
  assert.equal((waitingMarkup.match(/data-battle-roll-shortcut="all"/g) ?? []).length, 1);
  assert.doesNotMatch(waitingMarkup, /data-battle-menu="(?:action|bonus)"/);
  assert.doesNotMatch(waitingMarkup, /data-battle-command-open="normal-attack"/);

  beginOwnTurn(waiting);
  const ownTurnMarkup = renderBattleConsole(waiting);
  for (const hook of [
    'data-battle-command-open="normal-attack"',
    'data-battle-menu="incoming"',
    'data-battle-roll-shortcut="all"',
  ]) {
    assert.equal((ownTurnMarkup.match(new RegExp(hook, "g")) ?? []).length, 1, hook);
  }
  assert.doesNotMatch(ownTurnMarkup, /data-battle-command-open="opportunity-unarmed"/);
  assert.match(ownTurnMarkup, /aria-label="Реакция: есть"/);
  assert.doesNotMatch(ownTurnMarkup, /data-battle-menu="action"/);
  assert.doesNotMatch(ownTurnMarkup, /data-battle-menu="bonus"/);
  assert.match(ownTurnMarkup, /<h2>Действие/);
  assert.match(ownTurnMarkup, /<h2>Бонусное/);
  assert.doesNotMatch(ownTurnMarkup, /<h2>События/);
  for (const card of ownTurnMarkup.matchAll(/<button\b[^>]*class="battle-home-action[^"]*"[^>]*>[\s\S]*?<\/button>/g)) {
    assert.doesNotMatch(card[0].slice(card[0].indexOf(">") + 1), /<(?:button|a|input|select)\b/);
  }

  waiting.battleConsole.current.phaseBeforePause = "own-turn";
  waiting.battleConsole.current.phase = "paused";
  const pausedMarkup = renderBattleConsole(waiting);
  assert.doesNotMatch(pausedMarkup, /class="battle-home-action/);
  assert.match(pausedMarkup, /data-battle-command="resume-battle"/);
});

test("Dexterity-save Evasion consequence is explicit and corrections do not recalculate HP", () => {
  openCharacterSession("sara-velaris", () => ({ status: "missing" }));
  const hpBefore = getState().combat.hp.current;
  const tempBefore = getState().combat.hp.temp;
  const recorded = recordCharacterRoll({
    kind: "saving-throw",
    id: "dexterity",
    rollMode: "normal",
    firstD20: "1",
    dc: "30",
    incomingDamage: "17",
    consequenceProfile: "save-half",
  });

  assert.equal(recorded.status, "applied");
  assert.equal(recorded.record.evasionEligible, true);
  assert.equal(recorded.record.dcResult, false);
  const resolved = resolveCharacterRollConsequence(recorded.record.id, "apply-to-character");
  assert.equal(resolved.status, "applied");
  assert.equal(resolved.record.consequence.calculatedDamage, 8);
  const hpAfter = getState().combat.hp.current;
  const tempAfter = getState().combat.hp.temp;
  assert.ok(hpAfter <= hpBefore);
  assert.ok(tempAfter <= tempBefore);
  assert.equal(
    hpBefore + tempBefore - (hpAfter + tempAfter),
    8,
  );
  const corrected = correctCharacterRollOutcome(recorded.record.id, "success");
  assert.equal(corrected.status, "applied");
  assert.equal(corrected.record.dcResult, true);
  assert.equal(corrected.record.consequence.calculatedDamage, 8);
  assert.equal(getState().combat.hp.current, hpAfter);
  assert.equal(getState().combat.hp.temp, tempAfter);
});

test("modern applied incoming-damage consequence closes a rest window only with gameplay", () => {
  openCharacterSession("sara-velaris", () => ({ status: "missing" }));
  updateState((draft) => {
    draft.monk.functionalRuntime = {
      version: 1,
      operations: {},
      rest: { id: "modern-damage-rest", kind: "short", phase: "hit-dice", hitDiceSpent: 0 },
    };
    return draft;
  });
  const roll = recordCharacterRoll({
    kind: "saving-throw", id: "dexterity", rollMode: "normal", firstD20: "4",
  }, { outcome: "failure", askForDamage: true });
  assert.equal(roll.status, "applied");
  assert.equal(getState().monk.functionalRuntime.rest.phase, "hit-dice");
  assert.equal(resolveCharacterRollConsequence(roll.record.id, "has-damage").status, "applied");
  assert.equal(getState().monk.functionalRuntime.rest.phase, "hit-dice");
  const invalid = resolveCharacterRollConsequence(
    roll.record.id, "apply-to-character", { damage: "", damageBasis: "dm-final" },
  );
  assert.notEqual(invalid.status, "applied");
  assert.equal(getState().monk.functionalRuntime.rest.phase, "hit-dice");
  const applied = resolveCharacterRollConsequence(
    roll.record.id, "apply-to-character", { damage: "4", damageBasis: "dm-final" },
  );
  assert.equal(applied.status, "applied");
  assert.equal(getState().monk.functionalRuntime.rest.phase, "superseded");
});
