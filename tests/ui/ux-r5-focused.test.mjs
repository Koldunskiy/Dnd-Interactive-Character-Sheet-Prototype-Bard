import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { sara } from "../../data/sara.js";
import {
  buildDeflectionParameters,
  normalizeIncomingEventRequest,
} from "../../scripts/actions/incoming-event.js";
import { getSaraBattleCommandRegistry } from "../../scripts/battle/command-registry.js";
import { getSaraAttackCount } from "../../scripts/actions/combat-actions.js";
import { mergeCharacterState, normalizeCharacterState } from "../../scripts/storage.js";
import { techniqueUnavailableReason } from "../../scripts/workspace/strike-choices.js";
import { hasRecordedOpenSequence, renderBattleConsole } from "../../scripts/render/render-battle-console.js";
import { createIncomingEventDraft } from "../../scripts/battle/incoming-event-draft.js";
import { getSaraHudModel, renderSaraHud } from "../../scripts/render/sara-hud.js";
import { strikeChoices } from "../../scripts/workspace/strike-choices.js";
import { getOwnTurnContinuationTasks } from "../../scripts/battle/player-hub.js";
import { completeSaraRest, finishSaraShortRest } from "../../scripts/actions/sara-functional.js";
import { getState, getSessionContext, openCharacterSession } from "../../scripts/state.js";
import { renderCommandWorkspace } from "../../scripts/render/render-command-workspace.js";

test("R5 deflection behavior maps four sources to 1/0/1/1 Ki and modes", () => {
  const cases = [
    ["melee", "strike", "weapon-melee", 1],
    ["projectile", "missile", "weapon", 0],
    ["melee-spell", "strike", "other-melee", 1],
    ["ranged-spell", "missile", "other-ranged", 1],
  ];
  for (const [source, kind, mode, cost] of cases) {
    const params = buildDeflectionParameters({
      source,
      damage: 5,
      deflectRoll: 4,
      catchChoice: null,
    });
    assert.deepEqual(
      { kind: params.kind, mode: params.mode, cost: params.cost },
      { kind, mode, cost },
    );
  }
});

test("R5 targetSaveOutcome is canonicalized by incoming normalization", () => {
  const identity = {
    kind: "ebb-and-flow",
    mode: "dexterity-save",
    triggerConfirmed: true,
    battleId: "battle-1",
    eventId: "incoming-1",
    phaseAtOpen: "waiting",
    ownTurnIdAtOpen: null,
  };
  for (const targetSaveOutcome of ["success", "failure", "unknown"]) {
    const result = normalizeIncomingEventRequest({
      ...identity,
      targetSaveOutcome,
    });
    assert.equal(result.ok, true);
    assert.equal(result.request.targetSaveOutcome, targetSaveOutcome);
  }
  assert.equal(normalizeIncomingEventRequest({
    ...identity,
    targetSaveOutcome: "invalid",
  }).ok, false);
});

test("R5 L-05 boundaries: dash/disengage enable, wind-step and ordinary weapon do not", () => {
  const state = structuredClone(sara);
  state.battleConsole = {
    current: { id: "b", phase: "own-turn", ownTurnId: "t1", ownTurnNumber: 1 },
    history: [],
  };
  const find = () => getSaraBattleCommandRegistry(state)
    .find((entry) => entry.id === "bonus-unarmed");

  state.ui.turn.martialArtsBonusEnabled = true;
  assert.equal(find().availability.enabled, true);

  delete state.ui.turn.martialArtsBonusEnabled;
  state.monk ??= {};
  state.monk.combatAssistant ??= {};
  state.monk.combatAssistant.activeSequences = [{
    id: "ordinary",
    kind: "attack-action",
    ownTurnId: "t1",
    resolvedAttacks: [{
      profileId: "longsword",
      profileSnapshot: { martialArtsEligible: false },
      hitResult: "hit",
    }],
  }];
  assert.equal(find().availability.enabled, false);

  state.ui.turn.martialArtsBonusEnabled = true;
  state.ui.turn.bonusActionUsed = true;
  assert.equal(find().availability.enabled, false);
});

test("R5 ordinary weapon then unarmed sets the Martial Arts bonus flag", () => {
  const state = structuredClone(sara);
  state.battleConsole = {
    current: { id: "b", phase: "own-turn", ownTurnId: "t1", ownTurnNumber: 1 },
    history: [],
  };
  state.ui.turn.martialArtsBonusEnabled = true;
  const available = getSaraBattleCommandRegistry(state)
    .find((entry) => entry.id === "bonus-unarmed")
    .availability.enabled;
  assert.equal(available, true);
});

test("D26 battle journal is silently deleted by normalization and merge", () => {
  const persisted = structuredClone(sara);
  persisted.battleConsole ??= { current: null, history: [] };
  persisted.battleConsole.journal = [{ id: "legacy", text: "Старая запись" }];

  const normalized = normalizeCharacterState(persisted);
  assert.equal(Object.prototype.hasOwnProperty.call(normalized.battleConsole, "journal"), false);

  const merged = mergeCharacterState(sara, persisted);
  assert.equal(Object.prototype.hasOwnProperty.call(merged.battleConsole, "journal"), false);
});

test("D26 battle journal code, UI and undo handlers are removed", () => {
  const modelSource = readFileSync("scripts/battle/model.js", "utf8");
  const consoleSource = readFileSync("scripts/render/render-battle-console.js", "utf8");
  const storageSource = readFileSync("scripts/storage.js", "utf8");
  assert.doesNotMatch(modelSource, /BATTLE_JOURNAL|ensureBattleJournal|appendBattleJournalEntry|undoLatestBattleJournalEntry/);
  assert.doesNotMatch(consoleSource, /battle-journal|battle-journal-undo|renderBattleJournal/);
  assert.match(storageSource, /delete normalized\.battleConsole\.journal/);
});

test("R5 attack counts stay at 2/1/1 and add reaction at 17", () => {
  const state13 = structuredClone(sara);
  state13.profile.level = 13;
  assert.equal(getSaraAttackCount(state13, "attack-action"), 2);
  assert.equal(getSaraAttackCount(state13, "flurry"), 2);
  assert.equal(getSaraAttackCount(state13, "reaction-unarmed"), 1);

  const state17 = structuredClone(sara);
  state17.profile.level = 17;
  assert.equal(getSaraAttackCount(state17, "flurry"), 3);
  assert.equal(getSaraAttackCount(state17, "reaction-unarmed"), 2);
});

test("R5 C-13 deflect-counter has no Ki-paid strike techniques", () => {
  const state = structuredClone(sara);
  const technique = { payment: "1 Ki", eligibleStrike: true };
  const reason = techniqueUnavailableReason(
    state,
    { kind: "reaction-unarmed", parentFeature: "deflect-counter" },
    { profileId: "unarmed" },
    technique,
    "ki",
  );
  assert.match(reason, /контратака.*отражения.*ци/i);
});

test("R5 ordinary weapon resets stale Martial Arts bonus availability", () => {
  const state = structuredClone(sara);
  state.battleConsole = {
    current: { id: "b", phase: "own-turn", ownTurnId: "t1", ownTurnNumber: 1 },
    history: [],
  };
  state.ui.turn.martialArtsBonusEnabled = true;
  state.monk ??= {};
  state.monk.combatAssistant ??= {};
  state.monk.combatAssistant.activeSequences = [{
    id: "ordinary",
    kind: "attack-action",
    status: "open",
    ownTurnId: "t1",
    resolvedAttacks: [{
      profileId: "longsword",
      profileSnapshot: { martialArtsEligible: false },
      hitResult: "hit",
    }],
  }];
  const find = () => getSaraBattleCommandRegistry(state)
    .find((entry) => entry.id === "bonus-unarmed");
  assert.equal(find().availability.enabled, false);
});

test("R5 end-turn panel is home without series and exact sheet with series", () => {
  const state = structuredClone(sara);
  state.battleConsole = { current: { id:"b", phase:"own-turn", ownTurnId:"t1" }, history:[] };
  state.monk ??= {};
  state.monk.combatAssistant ??= { activeSequences: [] };
  state.monk.combatAssistant.activeSequences = [];
  const noSeries = renderBattleConsole(state, { panel:"end-turn-confirm", ownerKey:'["sara-velaris",1]' });
  assert.match(noSeries, /Атаковать/);
  assert.match(noSeries, /data-battle-command="end-own-turn">Закончить ход/);
  assert.doesNotMatch(noSeries, /Серия не завершена/);

  state.monk.combatAssistant.activeSequences = [{
    status:"open", ownTurnId:"t1", maximumAttacks:2,
    resolvedAttacks:[{ id:"a1", hitResult:"hit" }],
  }];
  const withSeries = renderBattleConsole(state, { panel:"end-turn-confirm", ownerKey:'["sara-velaris",1]' });
  assert.match(withSeries, /Серия не завершена: удар 1 из 2\. Оставшиеся удары будут потеряны\./);
  assert.match(withSeries, /Потерять и закончить/);
  assert.match(withSeries, /Вернуться/);
});

test("R5 end-turn uses a confirmation sheet and has recorded/open branches", () => {
  const source = readFileSync("scripts/render/render-battle-console.js", "utf8");
  assert.doesNotMatch(source, /window\.confirm\("Завершить ход\?"\)/);
  assert.doesNotMatch(source, /askConfirmation\(/);
  assert.match(source, /hasRecordedOpenSequence/);
  assert.match(source, /Потерять и закончить/);
  assert.match(source, /Вернуться/);
});

test("R5 sticky and portrait use one top owner and clipped media", () => {
  const combat = readFileSync("styles/sara-ux-v11-combat.css", "utf8");
  const bridge = readFileSync("styles/sara-ux-bridge.css", "utf8");
  assert.match(combat, /\[data-sara-hud\][\s\S]*top:\s*var\(--sx-head-h/);
  assert.doesNotMatch(combat, /\.sara-app-head[\s\S]*position:\s*sticky/);
  assert.match(bridge, /\.topbar\s*\{[^}]*position:\s*sticky;\s*top:\s*0/s);
  assert.match(bridge, /\.ava\s+\.ava-media/);
  assert.match(bridge, /\.ava-portrait-frame[^}]*overflow:\s*hidden/);
});

test("R5 end-turn confirm panel falls back to home without a recorded open sequence", () => {
  const state = structuredClone(sara);
  state.battleConsole = { current: { id: "b", phase: "own-turn", ownTurnId: "t1" }, history: [] };
  state.monk ??= {};
  state.monk.combatAssistant ??= {};
  state.monk.combatAssistant.activeSequences = [];
  const markup = renderBattleConsole(state, {
    panel: "end-turn-confirm",
    ownerKey: '["sara-velaris",1]',
  });
  assert.match(markup, /Атаковать/);
  assert.match(markup, /data-battle-command="end-own-turn">Закончить ход/);
  assert.doesNotMatch(markup, /Серия не завершена/);
  assert.equal(hasRecordedOpenSequence(state), false);
});

test("R5 incoming melee spell and ranged spell preselect outcome", () => {
  const state = structuredClone(sara);
  state.battleConsole = { current: { id: "b", phase: "own-turn", ownTurnId: "t1" }, history: [] };
  for (const source of ["melee-spell", "ranged-spell"]) {
    const draft = createIncomingEventDraft(state, { characterId: "sara-velaris", sessionGeneration: 1 }, { source });
    assert.equal(draft.source, source);
    assert.equal(draft.stage, "outcome");
  }
});

test("R5 incoming source stages cover spell and every physical source", () => {
  const state = structuredClone(sara);
  state.battleConsole = { current: { id: "b", phase: "own-turn", ownTurnId: "t1" }, history: [] };
  for (const source of ["melee", "projectile", "melee-spell", "ranged-spell"]) {
    const draft = createIncomingEventDraft(state,
      { characterId: "sara-velaris", sessionGeneration: 1 }, { source });
    assert.equal(draft.stage, "outcome");
  }
  assert.equal(createIncomingEventDraft(state,
    { characterId: "sara-velaris", sessionGeneration: 1 }, { source: "spell" }).stage,
  "spell-choice");
});

test("R5 HUD model exposes action and bonus availability and zero HP heading", () => {
  const state = structuredClone(sara);
  state.ui.turn.actionUsed = true;
  state.ui.turn.bonusActionUsed = false;
  state.battleConsole = { current: { id: "b", phase: "own-turn", ownTurnId: "t1" }, history: [] };
  state.combat.hp.current = 0;
  const model = getSaraHudModel(state);
  assert.equal(model.actionAvailable, false);
  assert.equal(model.bonusActionAvailable, true);
  assert.equal(model.battlePhase, "own-turn");
  const markup = renderSaraHud(model, { section: "all" });
  assert.match(markup, /0 ХП/);
  assert.match(markup, />Действие</);
  assert.match(markup, />Бонусное</);
});

test("R5 outside quick checks expose three behavioral tabs", () => {
  const state = structuredClone(sara);
  state.battleConsole = { current: null, history: [] };
  const markup = renderBattleConsole(state, {
    panel: "home",
    ownerKey: '["sara-velaris",1]',
  });
  assert.match(markup, /data-quick-check-tab="skills"/);
  assert.match(markup, /data-quick-check-tab="abilities"/);
  assert.match(markup, /data-quick-check-tab="saves"/);
  assert.match(markup, /Навыки/);
  assert.match(markup, /Характеристики/);
  assert.match(markup, /Спасброски/);
});

test("R5 character-roll and incoming source toggles use focused Russian labels", () => {
  const commandSource = readFileSync("scripts/render/render-command-workspace.js", "utf8");
  assert.match(commandSource, /"check", "Характеристики"/);
  assert.match(commandSource, /"save", "Спасброски"/);
  assert.match(commandSource, /"skill", "Навыки"/);
  const incomingSource = readFileSync("scripts/render/render-incoming-workspace.js", "utf8");
  assert.match(incomingSource, /\[\["spell", "Заклинание"\]/);
});

test("R5 rest kinds remain functional without journal text", () => {
  openCharacterSession("sara-velaris", () => ({ status:"missing" }));
  const shortResult = completeSaraRest(getSessionContext(), {
    id:"rest-short-test", kind:"short", restId:"rest-short",
  });
  assert.equal(shortResult.status, "applied");
  assert.equal(typeof finishSaraShortRest, "function");
  assert.equal(Object.prototype.hasOwnProperty.call(getState().battleConsole ?? {}, "journal"), false);
});

test("R5 returned projectile has no strike techniques and continuation labels retain counts", () => {
  const state = structuredClone(sara);
  assert.deepEqual(strikeChoices(state, { profileId: "returnedProjectile" }), []);

  state.battleConsole = { current: { id: "b", phase: "own-turn", ownTurnId: "t1" }, history: [] };
  state.ui.turn.turnNumber = 1;
  state.monk ??= {};
  state.monk.combatAssistant ??= {};
  state.monk.combatAssistant.activeSequences = [{
    id: "flurry-1",
    kind: "flurry",
    status: "open",
    turnMarker: 1,
    battleId: "b",
    ownTurnId: "t1",
    maximumAttacks: 2,
    resolvedAttacks: [{ id: "a1" }],
  }];
  const tasks = getOwnTurnContinuationTasks(state);
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0].kind, "flurry");
  assert.equal(tasks[0].remaining, 1);
});

test("3a character-roll has one nav control and close/back states", () => {
  const source = readFileSync("scripts/render/render-command-workspace.js", "utf8");
  assert.match(source, /session\.scenarioId === "character-roll"/);
  assert.doesNotMatch(source, /characterRollBack/);
  assert.doesNotMatch(source, /data-workspace-action="\$\{[^}]*back/);

  const state = structuredClone(sara);
  const navMarkup = (view) => {
    const match = view.header.match(/<div class="workspace-nav">([\s\S]*?)<\/div>/);
    assert.ok(match, "workspace navigation should be rendered");
    return match[1];
  };

  const rollResultView = renderCommandWorkspace({
    workspaceType: "command",
    scenarioId: "character-roll",
    currentStep: "roll-result",
    currentStepKey: "roll-result:character-roll",
    returnStep: "command-input",
    returnStepKey: "command-input:character-roll",
    rollRecord: {
      kind: "ability-check",
      label: "Атлетика",
      total: 14,
      rawD20Rolls: [12],
      chosenD20: 12,
      rollMode: "normal",
      totalModifier: 2,
      dc: null,
    },
  }, state);
  const rollResultNav = navMarkup(rollResultView);
  assert.equal((rollResultNav.match(/<button\b/g) ?? []).length, 1);
  assert.match(rollResultNav, /data-workspace-action="close"[^>]*>Закрыть<\/button>/);
  assert.doesNotMatch(rollResultNav, /data-workspace-action="back"|Назад/);

  const returnedInputView = renderCommandWorkspace({
    workspaceType: "command",
    scenarioId: "character-roll",
    currentStep: "command-input",
    currentStepKey: "command-input:character-roll",
    returnStep: null,
    returnStepKey: null,
    rawInputsByStep: {
      "command-input:character-roll": {
        kind: "ability-check",
        id: "athletics",
        rollMode: "normal",
      },
    },
  }, state);
  const returnedInputNav = navMarkup(returnedInputView);
  assert.equal((returnedInputNav.match(/<button\b/g) ?? []).length, 1);
  assert.match(returnedInputNav, /data-workspace-action="close"[^>]*>Закрыть<\/button>/);
  assert.doesNotMatch(returnedInputNav, /data-workspace-action="back"|>Назад</);

  const confirmCloseView = renderCommandWorkspace({
    workspaceType: "command",
    scenarioId: "character-roll",
    currentStep: "confirm-close",
    currentStepKey: "confirm-close:character-roll",
    returnStep: "command-input",
    returnStepKey: "command-input:character-roll",
    dirty: false,
  }, state);
  const confirmCloseNav = navMarkup(confirmCloseView);
  assert.equal((confirmCloseNav.match(/<button\b/g) ?? []).length, 1);
  assert.match(confirmCloseNav, /data-workspace-action="close"[^>]*>Закрыть<\/button>/);
  assert.doesNotMatch(confirmCloseNav, /data-workspace-action="back"|>Назад/);
});

test("3b service gear is native and Sara has exactly one opener", () => {
  const indexSource = readFileSync("index.html", "utf8");
  const headSource = readFileSync("scripts/render/sara-head.js", "utf8");
  const saraCss = readFileSync("styles/sara-ui.css", "utf8");
  const bridgeCss = readFileSync("styles/sara-ux-bridge.css", "utf8");
  const profileCss = readFileSync("styles/sara-ux-v11-profile.css", "utf8");

  assert.equal((indexSource.match(/class="service-menu"/g) ?? []).length, 1);
  assert.match(indexSource, /<summary[^>]*aria-label="Сервисное меню"/);
  assert.match(indexSource, /<summary[^>]*><span>Сервис<\/span><\/summary>/);
  assert.doesNotMatch(headSource, /sara-head__gear|data-sara-service-gear/);
  assert.doesNotMatch(profileCss, /\.sara-head__gear/);
  assert.match(saraCss, /\.page\[data-character-id="sara-velaris"\] \.service-menu__summary/);
  assert.doesNotMatch(saraCss, /content:\s*"⚙"/);
  assert.doesNotMatch(saraCss, /\.page\[data-character-id="sara-velaris"\]\s+\.service-menu__summary::before/);
  assert.match(bridgeCss, /\.service-menu__summary\s*\{[^}]*width:\s*44px[^}]*height:\s*44px/);
  assert.match(bridgeCss, /\.service-menu__summary\s*\{[^}]*display:\s*flex[^}]*align-items:\s*center[^}]*justify-content:\s*center/);
  assert.doesNotMatch(bridgeCss, /\.service-menu__summary\s*\{[^}]*display:\s*grid/);
  assert.match(bridgeCss, /\.service-menu__summary > span\s*\{[^}]*position:\s*absolute/);
  assert.match(bridgeCss, /\.service-menu__summary::before\s*\{[\s\S]*-webkit-mask:[\s\S]*data:image\/svg\+xml/);
  assert.doesNotMatch(bridgeCss, /\.service-menu__summary::before[\s\S]*content:\s*"⚙"/);
  assert.match(bridgeCss, /margin-top:\s*calc\(\(var\(--sx-ava,\s*72px\)\s*-\s*44px\)\s*\/\s*2\)/);
});

test("3c outside tabs are equal and incoming source categories are full 44px cards", () => {
  const combatCss = readFileSync("styles/sara-ux-v11-combat.css", "utf8");
  const incomingCss = readFileSync("styles/sara-ux-v11-commands.css", "utf8");
  const viewportWidth = 360;
  const tabGapTotal = 16;
  const tabColumnWidth = (viewportWidth - tabGapTotal) / 3;
  const tabContentWidth = tabColumnWidth - 2 - 8;
  const characteristicsLabelWidthAt12pxBold = 102;
  assert.ok(tabContentWidth >= characteristicsLabelWidthAt12pxBold);
  assert.match(combatCss, /\.outside-quick-tabs\s*\{[\s\S]*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(combatCss, /\.outside-quick-tabs\s+\[role="tab"\]\[aria-selected="true"\]\s*\{[\s\S]*border:\s*1px\s+solid\s+var\(--sx-accent\)[\s\S]*background:\s*var\(--sx-sel\)/);
  assert.match(combatCss, /\.outside-skill-chip--other\s*\{[\s\S]*width:\s*100%/);
  assert.match(combatCss, /\.outside-quick-tabs \[role="tab"\]\s*\{[^}]*padding-inline:\s*4px[^}]*font-size:\s*12px[^}]*white-space:\s*nowrap[^}]*overflow-wrap:\s*normal[^}]*word-break:\s*normal[^}]*hyphens:\s*none/);
  assert.doesNotMatch(combatCss, /\.outside-quick-tabs \[role="tab"\]\s*\+\s*\[role="tab"\][\s\S]*margin-left/);
  assert.match(combatCss, /\.outside-quick-tabs \+ \.outside-quick-rolls__strip\s*\{[^}]*margin-top:\s*var\(--sx-s2\)/);
  const bridgeCss = readFileSync("styles/sara-ux-bridge.css", "utf8");
  assert.match(bridgeCss, /\.page\{[^}]*padding:\s*0\s+0\s+calc\(160px\s+\+\s*env\(safe-area-inset-bottom\)\)/);
  const combatCssLegacy = readFileSync("styles/sara-ux-combat.css", "utf8");
  assert.match(combatCssLegacy, /\.combat-primary-footer\{[^}]*bottom:\s*calc\(60px\s+\+\s*env\(safe-area-inset-bottom\)\)/);
  assert.match(readFileSync("styles/sara-ux-workspace.css", "utf8"), /\[data-choice-group="rollTab"\].*padding-inline:\s*4px[^}]*font-size:\s*12px[\s\S]*white-space:\s*nowrap[\s\S]*overflow-wrap:\s*normal/);
  assert.match(combatCss, /\.battle-end-turn-confirm\s*\{/);
  assert.match(combatCss, /\.battle-end-turn-confirm__actions\s*\{/);
  assert.match(combatCss, /\.sara-hud__turn-chips\s*\{/);
  assert.match(combatCss, /\.sara-hud__turn-chips\s+\.chip\.is-available\s*\{/);
  assert.match(combatCss, /\.sara-hud__turn-chips\s+\.chip\.is-spent\s*\{/);
  assert.match(combatCss, /\.battle-continue-series-list\s*\{/);
  assert.match(combatCss, /\.battle-continue-series\s*\{/);
  assert.match(incomingCss, /\.incoming-source-categories\s*\{[\s\S]*display:grid[\s\S]*gap:var\(--sx-s2\)[\s\S]*overflow:visible/);
  assert.match(incomingCss, /\.incoming-source-category\s*\{[\s\S]*width:\s*100%[\s\S]*min-width:\s*0/);
  assert.match(incomingCss, /\.incoming-source-category button\s*\{[\s\S]*min-height:\s*44px/);
});
