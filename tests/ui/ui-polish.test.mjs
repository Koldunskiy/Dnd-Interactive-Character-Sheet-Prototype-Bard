import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { sara } from "../../data/sara.js";
import { APP_PREFERENCES_KEY } from "../../scripts/characters.js";
import {
  getState,
  openCharacterSession,
  readAppPreferences,
  saveAppPreferences,
  updateState,
} from "../../scripts/state.js";
import {
  applyResolvedTheme,
  clearRuntimeCharacterThemeOverride,
  getSelectedCharacterTheme,
  resolveCharacterTheme,
  setRuntimeCharacterThemeOverride,
} from "../../scripts/themes.js";
import { calculateCharacterRoll } from "../../scripts/rolls/character-roll.js";
import {
  correctCharacterRollOutcome,
  recordAndAmendCharacterRoll,
  recordCharacterRoll,
  resolveCharacterRollConsequence,
} from "../../scripts/rolls/roll-commands.js";
import { getSaraRollBreakdown } from "../../scripts/rolls/providers/sara-roll-breakdown.js";
import { renderBattleConsole } from "../../scripts/render/render-battle-console.js";
import { renderCommandWorkspace } from "../../scripts/render/render-command-workspace.js";
import { renderAttackWorkspace } from "../../scripts/render/render-attack-workspace.js";
import { getSaraInitiativeSnapshot } from "../../scripts/battle/providers/sara-initiative.js";

test("end-battle controls are visible on exactly the active initiative surface", async () => {
  const css = await readFile(
    new URL("../../styles/battle-console.css", import.meta.url), "utf8",
  );
  assert.match(css, /\.battle-console-init-form > header \[data-sara-end-battle\]\s*\{\s*display:\s*none;/);
  assert.match(css, /\.battle-console-init-form\[data-initiative-presentation="true"\] > header \[data-sara-end-battle\]\s*\{\s*display:\s*inline-flex;/);
  assert.match(css, /\.sara-combat-shell\[data-initiative-presenting="true"\] \.sara-app-head__title \[data-sara-end-battle\]\s*\{\s*display:\s*none;\s*pointer-events:\s*none;/);
});

test("Sara primary quick-roll keeps its selected style without overriding disabled state", async () => {
  const css = await readFile(
    new URL("../../styles/sara-ui.css", import.meta.url), "utf8",
  );
  assert.match(css, /\.page\[data-character-id="sara-velaris"\] \.battle-quick-rolls > \.battle-home-action\.battle-home-action--primary\s*\{[^}]*min-height:\s*92px;[^}]*border-color:\s*var\(--sara-accent\);[^}]*background:\s*linear-gradient\(110deg,\s*var\(--sara-selected\),\s*var\(--sara-card\)\);/);
  assert.match(css, /\.battle-home-action\.battle-home-action--primary:hover:not\(:disabled\)\s*\{[^}]*background:\s*linear-gradient\(110deg,\s*var\(--sara-selected\),\s*var\(--sara-card\)\);/);
  assert.match(css, /\.battle-home-action\.battle-home-action--primary:disabled,\s*\.page\[data-character-id="sara-velaris"\] \.battle-quick-rolls > \.battle-home-action\.battle-home-action--primary:disabled:hover\s*\{[^}]*border-style:\s*dashed;[^}]*color:\s*var\(--sara-muted\);[^}]*background:\s*var\(--sara-background\);[^}]*cursor:\s*not-allowed;/);
});

test("preview 03 presentation styles retain a wide shell and full-width phone action cards", async () => {
  const css = await readFile(
    new URL("../../styles/preview-03.css", import.meta.url), "utf8",
  );
  assert.match(css, /\.page\[data-character-id\]\s*\{[^}]*max-width:\s*1280px;[^}]*safe-area-inset/);
  assert.match(css, /\.page\[data-character-id\] \.app-layout\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\);/);
  assert.match(css, /\.page\[data-character-id\] \.battle-home-action__meta\s*\{[^}]*grid-area:\s*meta;[^}]*border-top:/);
  assert.match(css, /@media \(max-width: 699px\)\s*\{[\s\S]*?\.page\[data-character-id\] \.battle-quick-rolls\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\);/);
  assert.match(css, /--preview-hp:\s*#d77989;[\s\S]*?--preview-energy:\s*#73c9cb;/);
  assert.doesNotMatch(css, /html\s*,\s*body\s*\{[^}]*overflow-x:\s*hidden/);
  assert.match(css, /\.page\[data-character-id\] \.battle-quick-rolls > \.battle-home-action\s*\{[^}]*grid-template-columns:[^}]*grid-template-areas:[^}]*min-width:\s*0;[^}]*min-height:\s*0;[^}]*height:\s*auto;/s);
  assert.doesNotMatch(css, /\.page\[data-character-id\] \.battle-quick-rolls > \.battle-home-action\s*\{\s*min-height:\s*92px;/);
});

test("profile hero ownership uses one column and profile.css controls its stats grid", async () => {
  const [profileCss, previewCss, saraCss] = await Promise.all([
    readFile(new URL("../../styles/profile.css", import.meta.url), "utf8"),
    readFile(new URL("../../styles/preview-03.css", import.meta.url), "utf8"),
    readFile(new URL("../../styles/sara-ui.css", import.meta.url), "utf8"),
  ]);
  assert.match(profileCss, /\.profile-hero\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\);/);
  assert.match(profileCss, /\.profile-hero-main\s*\{[^}]*width:\s*100%;[^}]*max-width:\s*100%;[^}]*min-width:\s*0;/);
  assert.match(profileCss, /\.profile-hero-stats\s*\{[^}]*width:\s*100%;[^}]*grid-template-columns:\s*repeat\(auto-fit,\s*minmax\(min\(160px,\s*100%\),\s*1fr\)\);/);
  assert.doesNotMatch(previewCss, /\.page\[data-character-id\]\s+:is\([^)]*profile-hero-stats|\.page\[data-character-id\]\s+\.profile-hero\s*\{[^}]*grid-template-columns/);
  assert.doesNotMatch(saraCss, /\.page\[data-character-id="sara-velaris"\]\s+\.profile-hero-stats\s*\{[^}]*grid-template-columns:\s*repeat\(3/);
});

test("profile hero has no two-column media rule and technique list has a component-owned grid", async () => {
  const [profileCss, techniqueCss] = await Promise.all([
    readFile(new URL("../../styles/profile.css", import.meta.url), "utf8"),
    readFile(new URL("../../styles/techniques.css", import.meta.url), "utf8"),
  ]);
  assert.doesNotMatch(profileCss,
    /@media \(max-width:\s*1100px\)\s*\{[\s\S]*?\.profile-hero\s*\{[\s\S]*?grid-template-columns:[\s\S]*?(?:minmax\(360px|minmax\(0,\s*1fr\)\s+minmax)/);
  assert.match(techniqueCss,
    /\.technique-list\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*repeat\(auto-fit,\s*minmax\(min\(100%,\s*250px\),\s*1fr\)\);[^}]*gap:\s*10px;/);
  assert.match(techniqueCss,
    /@media \(max-width:\s*699px\)\s*\{[\s\S]*?\.technique-list\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\);/);
});
import { dispatchSceneUi } from "../../scripts/battle/scene-ui-state.js";
import { startBattle } from "../../scripts/battle/transitions.js";

test("battle cards use compact reference composition and keep full spell details accessible", () => {
  const character = structuredClone(sara);
  const markup = renderBattleConsole(character);
  assert.match(markup, /battle-command-row/);
  assert.match(markup, /Ядовитые брызги/);
  assert.match(markup, /Мистическая регенерация/);
  assert.match(markup, /Дружба с животными/);
  assert.match(markup, /Внушение/);
  assert.doesNotMatch(markup, /Открыть панель/);
  assert.doesNotMatch(markup, /data-battle-navigate="techniques"/);
  assert.match(markup, /sara-app-head/);
  assert.match(markup, /data-sara-hud/);
  assert.doesNotMatch(markup, /sara-resources/);
  assert.match(markup, /data-combat-workspace-root/);
  const ownTurn = structuredClone(sara);
  ownTurn.battleConsole = {
    current: { id: "test-battle", phase: "own-turn", ownTurnNumber: 1 },
    history: [],
  };
  const ownTurnMarkup = renderBattleConsole(ownTurn);
  assert.match(ownTurnMarkup, /aria-label="Бюджет хода"/);
  assert.equal((ownTurnMarkup.match(/class="combat-budget__item /g) ?? []).length, 3);
  assert.doesNotMatch(ownTurnMarkup, /<strong>1<\/strong>|<strong>0<\/strong>/);
  const waiting = structuredClone(sara);
  assert.equal(startBattle(waiting, { rawD20: "10" }).ok, true);
  const waitingMarkup = renderBattleConsole(waiting);
  assert.doesNotMatch(waitingMarkup, /aria-label="Бюджет хода"/);

  const tools = dispatchSceneUi({}, { characterId: "sara-velaris", sessionGeneration: 1 }, "outside", {
    type: "set-panel", panel: "tools",
  });
  const toolsMarkup = renderBattleConsole(structuredClone(sara), tools);
  const toolsSection = toolsMarkup.match(/<section class="battle-secondary-tools">[\s\S]*?<\/section>/)?.[0] ?? "";
  assert.equal((toolsSection.match(/data-battle-menu="home"[^>]*aria-label="Закрыть"/g) ?? []).length, 1);
  assert.equal((toolsSection.match(/data-battle-menu="home"/g) ?? []).length, 1);
  assert.doesNotMatch(toolsSection, /data-battle-incoming-direct|data-battle-command-open="external-healing"|Проверка или спасбросок/);
  assert.doesNotMatch(toolsSection, /data-battle-command-open="completed-rest"/);
});

test("Sara exploration home keeps initiative closed until explicitly opened", () => {
  const character = structuredClone(sara);
  const markup = renderBattleConsole(character);
  assert.match(markup, /data-sara-hud/);
  assert.doesNotMatch(markup, /sara-resources/);
  assert.doesNotMatch(markup, /battle-console-resource__track/);
  assert.match(markup, /Начать бой/);
  assert.doesNotMatch(markup, /data-battle-form="start"/);
  assert.doesNotMatch(markup, /Начинается бой\?/);
  const initiative = getSaraInitiativeSnapshot(character);
  assert.equal(initiative.ok, true);
  const modifier = initiative.sources.reduce((total, source) => total + source.value, 0);
  const ui = dispatchSceneUi({}, { characterId: "sara-velaris", sessionGeneration: 1 }, "outside", {
    type: "open-initiative", mode: "start", rawD20: "", battleId: null,
  });
  const formMarkup = renderBattleConsole(character, ui);
  assert.match(formMarkup, /data-battle-form="start"/);
  assert.ok(formMarkup.indexOf("<header>") < formMarkup.indexOf("battle-console-init-fields"));
  assert.ok(formMarkup.indexOf("battle-console-init-fields") < formMarkup.indexOf("battle-console-init-actions"));
  assert.match(formMarkup, /battle-console-init-actions[\s\S]*?<output[^>]*data-initiative-total/);
  assert.match(formMarkup, /battle-console-init-actions[\s\S]*?<button type="submit"/);
  assert.ok(formMarkup.includes(`data-modifier="${modifier}"`));
});

test("initiative correction preview uses the sources recorded in the active battle", () => {
  const character = structuredClone(sara);
  assert.equal(startBattle(character, { rawD20: "12" }, { id: "stored-source-battle" }).ok, true);
  const storedSources = structuredClone(character.battleConsole.current.initiative.sources);
  character.abilities.dexterity = Math.max(1, Number(character.abilities.dexterity) - 2);
  const storedModifier = storedSources.reduce((sum, source) => sum + source.value, 0);
  const ui = dispatchSceneUi({}, { characterId: "sara-velaris", sessionGeneration: 1 }, "battle", {
    type: "open-initiative",
    mode: "correct",
    rawD20: "12",
    battleId: "stored-source-battle",
  });
  const markup = renderBattleConsole(character, ui);
  assert.ok(markup.includes(`data-modifier="${storedModifier}"`));
  assert.ok(markup.includes(`data-initiative-total aria-live="polite">${12 + storedModifier}</output>`));
  assert.match(markup, /data-battle-form="correct-initiative"/);
  const ownTurn = structuredClone(character);
  ownTurn.battleConsole.current.phase = "own-turn";
  const ownTurnUi = dispatchSceneUi({}, { characterId: "sara-velaris", sessionGeneration: 1 }, "battle", {
    type: "open-initiative",
    mode: "correct",
    rawD20: "12",
    battleId: "stored-source-battle",
  });
  assert.doesNotMatch(renderBattleConsole(ownTurn, ownTurnUi), /data-battle-command="end-own-turn"/);
});

test("battle cards and global surfaces have wrapping and theme-token safeguards", async () => {
  const [battleCss, themeCss, tokens, workspaceCss, saraCss] = await Promise.all([
    readFile(new URL("../../styles/battle-console.css", import.meta.url), "utf8"),
    readFile(new URL("../../styles/theme-surfaces.css", import.meta.url), "utf8"),
    readFile(new URL("../../styles/tokens.css", import.meta.url), "utf8"),
    readFile(new URL("../../styles/action-workspace.css", import.meta.url), "utf8"),
    readFile(new URL("../../styles/sara-ui.css", import.meta.url), "utf8"),
  ]);
  assert.match(battleCss, /\.battle-command-card__open\s*\{[\s\S]*?width:\s*100%/);
  assert.match(battleCss, /\.battle-command-card,\s*\.workspace-record,\s*\.workspace-post-hit\s*\{[\s\S]*?display:\s*grid/);
  assert.match(battleCss, /\.battle-command-card__chips\s*\{[\s\S]*?flex-wrap:\s*wrap/);
  assert.match(battleCss, /\.battle-command-card__chip\s*\{[\s\S]*?overflow-wrap:\s*anywhere/);
  assert.match(themeCss, /:root\[data-theme\]\s+dialog::backdrop/);
  assert.match(themeCss, /--backdrop/);
  assert.match(tokens, /:root\[data-theme="teal-slate"\]/);
  assert.match(tokens, /--color-accent:\s*var\(--accent\)/);
  assert.match(workspaceCss, /font-size:\s*clamp\(4rem,\s*18vw,\s*4\.75rem\)/);
  assert.match(saraCss, /\.sara-hud__primary\s*\{[^}]*grid-template-columns:\s*repeat\(auto-fit,\s*minmax\(min\(150px,\s*100%\),\s*1fr\)\)/);
  assert.match(battleCss, /\.battle-console-init-form\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  assert.match(battleCss, /\.battle-console-init-form\[data-initiative-presentation="true"\]\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)[^}]*grid-template-rows:\s*auto auto/);
  assert.match(battleCss, /\.battle-console-init-fields\s*\{[^}]*min-height:\s*0[^}]*overflow-y:\s*auto/);
  assert.match(battleCss, /\[data-sara-task-dock\]\[data-entry-active="true"\] \.sara-hud__secondary/);
  assert.match(battleCss, /--sara-bg:\s*#121d29/);
  assert.match(battleCss, /--sara-active:\s*#263a38/);
  assert.match(battleCss, /@media \(max-width:\s*767px\)[\s\S]*?\.sara-combat-shell \.combat-workspace-host \.workspace-entry-core[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  assert.match(workspaceCss, /\.action-workspace\[open\]\s*\{[\s\S]*?grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  assert.match(workspaceCss, /\.action-workspace__body\s*\{[\s\S]*?overflow-y:\s*auto/);
  assert.match(workspaceCss, /\.workspace-nav\s*\{[\s\S]*?flex-wrap:\s*wrap/);
  assert.match(tokens, /:root\[data-theme="teal-slate"\][\s\S]*?--panel-glow:\s*none/);
  assert.match(tokens, /--bg:\s*#101722/);
  assert.match(tokens, /--on-accent-muted:\s*#263b30/);
  assert.match(themeCss, /:root\[data-theme="teal-slate"\] \.btn--primary:hover:not\(:disabled\)/);
  assert.match(themeCss, /:root\[data-theme\] \.btn--primary small[\s\S]*?color:\s*var\(--on-accent-muted/);
  assert.match(themeCss, /:root\[data-theme\] \.btn:disabled:hover[\s\S]*?opacity:\s*0\.62/);
  assert.match(themeCss, /:root\[data-theme\] \.action-workspace__footer \[data-workspace-action="attack-hit"\]:not\(:disabled\)/);
  assert.match(themeCss, /:root\[data-theme\] \.workspace-roll-mode__option\[aria-pressed="true"\]/);
});

test("permanent Sara dock follows its real child order and keeps only the body flexible", async () => {
  const [html, css] = await Promise.all([
    readFile(new URL("../../index.html", import.meta.url), "utf8"),
    readFile(new URL("../../styles/sara-ui.css", import.meta.url), "utf8"),
  ]);
  const dockStart = html.indexOf('class="sara-task-dock');
  assert.notEqual(dockStart, -1);
  const dockHtml = html.slice(dockStart);
  const childHooks = [
    "data-sara-task-scene-controls",
    "data-sara-task-hud",
    "action-workspace__header",
    "data-workspace-error",
    "data-workspace-body",
    "action-workspace__footer",
  ];
  let priorIndex = -1;
  for (const hook of childHooks) {
    const index = dockHtml.indexOf(hook);
    assert.ok(index > priorIndex, `${hook} remains in the dock's declared order`);
    priorIndex = index;
  }
  assert.match(css, /\[data-sara-task-dock\]\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column/);
  assert.match(css, /\[data-sara-task-dock\]\s*>\s*\[data-workspace-body\]\s*\{[^}]*flex:\s*1 1 auto;[^}]*min-height:\s*0;[^}]*overflow:\s*auto/);
  assert.match(css, /\[data-workspace-error\][\s\S]{0,120}flex:\s*0 0 auto/);
  assert.doesNotMatch(css, /max-height:\s*min\(9[04]vh/);
});

test("damage-basis renderer only exposes the profile when full-effect is selected", () => {
  const record = {
    kind: "saving-throw",
    ability: "dexterity",
    manualOutcome: "failure",
    total: 14,
    rawD20Rolls: [10],
    chosenD20: 10,
    totalModifier: 4,
    rollMode: "normal",
    consequence: { status: "awaiting-damage-input" },
  };
  const renderBasis = (damageBasis) => renderCommandWorkspace({
    scenarioId: "character-roll",
    currentStep: "roll-result",
    currentStepKey: "roll-result:character-roll",
    rollRecord: record,
    rawInputsByStep: {
      "roll-result:character-roll": {
        damageBasis,
        damage: "19",
        effectProfile: "save-half",
      },
    },
  }, structuredClone(sara)).body;
  const finalDamage = renderBasis("dm-final");
  assert.match(finalDamage, /workspace-entry-core[\s\S]*?name="damage"[\s\S]*?data-consequence-total/);
  assert.doesNotMatch(finalDamage, /name="effectProfile"/);
  assert.match(finalDamage, /value="19"/);
  assert.match(finalDamage, /без дополнительного уменьшения/);
  const fullEffect = renderBasis("full-effect");
  assert.match(fullEffect, /name="effectProfile"/);
  assert.match(fullEffect, /value="19"/);
});

test("applied-unsaved workspace puts retry first and avoids replay controls", () => {
  const command = renderCommandWorkspace({
    scenarioId: "resource-correction",
    currentStep: "command-result",
    command: { titleRu: "Исправить ресурс", availability: { enabled: true } },
    appliedUnsaved: true,
  }, structuredClone(sara));
  assert.match(command.footer, /data-workspace-action="retry-save"/);
  assert.doesNotMatch(command.footer, /apply-command|data-workspace-action="done"/);

  const attack = renderAttackWorkspace({
    currentStep: "summary",
    appliedUnsaved: true,
    sequenceId: null,
    command: { titleRu: "Атака" },
  }, structuredClone(sara));
  assert.match(attack.footer, /data-workspace-action="retry-save"/);
  assert.doesNotMatch(attack.footer, /finish-workspace|next-attack|confirm-close/);
});

test("combat entry templates keep physical inputs beside totals and preserve critical dice", () => {
  const attackSession = {
    workspaceType: "attack",
    currentStep: "attack-input",
    currentStepKey: "attack-input:test",
    rawInputsByStep: { "attack-input:test": { rollMode: "normal", firstD20: "10" } },
    sequenceId: null,
    attackId: "attack-test",
    command: { titleRu: "Обычная атака" },
  };
  const normal = renderAttackWorkspace(attackSession, structuredClone(sara)).body;
  assert.match(normal, /workspace-entry-core[\s\S]*?data-die-picker="firstD20"[\s\S]*?data-attack-total/);
  assert.match(normal, /data-attack-formula/);
  assert.match(normal, /data-attack-status[\s\S]*?data-attack-validation/);
  assert.match(renderAttackWorkspace(attackSession, structuredClone(sara)).header,
    /workspace-task-heading/);
  assert.doesNotMatch(renderAttackWorkspace(attackSession, structuredClone(sara)).header,
    /data-workspace-action="(?:minimize|roll-defer)"/);
  assert.match(normal, /data-attack-status role="status"><\/p>/);

  attackSession.rawInputsByStep[attackSession.currentStepKey] = {
    rollMode: "advantage", firstD20: "10", secondD20: "15",
  };
  const advantage = renderAttackWorkspace(attackSession, structuredClone(sara)).body;
  assert.match(advantage, /data-die-picker="firstD20"[\s\S]*?data-attack-total/);
  assert.doesNotMatch(advantage, /secondD20|attack-mode-/, "advantage and disadvantage are no longer chosen in the app");
  assert.match(advantage, /<input type="hidden"[^>]*name="rollMode" value="normal">/);

  const damageSession = {
    currentStep: "damage-input",
    currentStepKey: "damage-input:attack-test",
    attackId: "attack-test",
    rawInputsByStep: { "damage-input:attack-test": { damage1: "4", damage2: "6" } },
    selectedDamage: { attack: {
      id: "attack-test", critical: true, hitResult: "hit",
      profileSnapshot: { damageDice: "1d6", damageModifier: 3 },
    } },
    error: "Проверьте физические результаты костей.",
  };
  const damage = renderAttackWorkspace(damageSession, structuredClone(sara)).body;
  assert.match(damage, /data-die-picker="damage1"/);
  assert.match(damage, /data-die-picker="damage2"/);
  assert.doesNotMatch(damage, /name="damage1"[^>]*data-number="true"/);
  assert.doesNotMatch(damage, /name="damage2"[^>]*data-number="true"/);
  assert.match(damage, /data-workspace-damage-preview/);
  assert.match(damage, /Проверьте физические результаты костей/);
});

test("P10 attack summary shows recorded hit damage, miss zero and damage total", () => {
  const state = structuredClone(sara);
  state.monk.combatAssistant ??= { activeSequences: [] };
  state.monk.combatAssistant.activeSequences = [{
    id: "summary-test",
    status: "open",
    maximumAttacks: 2,
    resolvedAttacks: [
      {
        id: "hit-one",
        slotNumber: 1,
        hitResult: "hit",
        critical: false,
        damageStatus: "recorded",
        damageTotalBeforeTargetModifiers: 7,
        damageRolls: ["4"],
        damageModifierSnapshot: 3,
        profileSnapshot: { damageDice: "1d6", damageModifier: 3 },
      },
      {
        id: "miss-two",
        slotNumber: 2,
        hitResult: "miss",
        critical: false,
        damageStatus: "not-applicable",
        damageTotalBeforeTargetModifiers: null,
      },
    ],
  }];
  const result = renderAttackWorkspace({
    workspaceType: "attack",
    currentStep: "summary",
    sequenceId: "summary-test",
    attackId: "hit-one",
    capabilities: { canContinueSequence: false },
  }, state);
  assert.match(result.body, /Удар 1\/2[\s\S]*Урон: 7/);
  assert.match(result.body, /Удар 2\/2[\s\S]*Промах · урон 0/);
  assert.match(result.body, /Итого урон: 7/);
  assert.equal((result.body.match(/до поправок цели/gi) ?? []).length, 1);
});

test("battle console omits the empty unfinished/history panel", () => {
  const markup = renderBattleConsole(structuredClone(sara));
  assert.doesNotMatch(markup, /Требует внимания · 0/);
});

test("new roll form omits DC and consequence inputs and renders a live total", () => {
  const session = {
    scenarioId: "character-roll",
    currentStep: "command-input",
    currentStepKey: "command-input:character-roll",
    rawInputsByStep: {
      "command-input:character-roll": {
        kind: "saving-throw",
        id: "dexterity",
        rollMode: "normal",
        firstD20: "14",
        dc: "22",
        incomingDamage: "9",
        consequenceProfile: "save-half",
      },
    },
    command: { titleRu: "Проверка или спасбросок" },
  };
  const markup = Object.values(renderCommandWorkspace(session, structuredClone(sara))).join("\n");
  assert.doesNotMatch(markup, /Сложность \(если известна\)|Входящий урон \(если применимо\)/);
  assert.doesNotMatch(markup, /name="(?:dc|incomingDamage|consequenceProfile)"/);
  assert.doesNotMatch(markup, /Подтвердить и записать/);
  assert.match(markup, /data-roll-total/);
  assert.match(markup, /workspace-entry-core[\s\S]*?name="firstD20"[\s\S]*?data-roll-total/);
  assert.match(markup, /data-roll-outcome="unknown"/);
  assert.doesNotMatch(markup, /data-roll-outcome="(?:success|failure)"|data-workspace-action="roll-mode-|Режим броска/);
});

test("late save-half profile can use the Evasion feature snapshot", () => {
  const breakdown = getSaraRollBreakdown(structuredClone(sara), "saving-throw", "dexterity");
  const preview = calculateCharacterRoll({
    kind: "saving-throw",
    rollMode: "normal",
    firstD20: "14",
  }, breakdown);
  assert.equal(preview.ok, true);
  assert.equal(preview.featureSnapshot.evasionAvailable, true);
});

test("spell-source selection preserves the chosen saving-throw ability", async () => {
  const controller = await readFile(
    new URL("../../scripts/workspace/dispatch.js", import.meta.url), "utf8",
  );
  const inputBranch = controller.match(
    /field\.name === "spellSaveSource" && field\.value === "spell" && field\.checked\) \{([\s\S]*?)\n  \}/,
  )?.[1] ?? "";
  assert.match(inputBranch, /draft\.kind = "saving-throw"/);
  assert.match(inputBranch, /draft\.rollMode = "advantage"/);
  assert.doesNotMatch(inputBranch, /draft\.id\s*=|firstD20|secondD20/);

  const breakdown = getSaraRollBreakdown(structuredClone(sara), "saving-throw", "dexterity");
  const preview = calculateCharacterRoll({
    kind: "saving-throw",
    id: "dexterity",
    rollMode: "advantage",
    firstD20: "8",
    secondD20: "13",
    spellSaveSource: true,
  }, breakdown);
  assert.equal(preview.ok, true);
  assert.equal(preview.ability, "dexterity");
  assert.equal(preview.totalModifier, breakdown.totalModifier);
  assert.deepEqual(preview.rawD20Rolls, [8, 13]);
});

test("manual outcome updates both checks and saving throws without creating another roll", () => {
  openCharacterSession("sara-velaris", () => ({ status: "missing" }));
  const created = recordCharacterRoll({
    kind: "ability-check",
    id: "athletics",
    rollMode: "normal",
    firstD20: "12",
  });
  assert.equal(created.status, "applied");
  const recordCount = getState().characterRolls.records.length;
  const result = correctCharacterRollOutcome(created.record.id, "success");
  assert.equal(result.status, "applied");
  assert.equal(result.record.id, created.record.id);
  assert.equal(result.record.manualOutcome, "success");
  assert.equal(result.record.dcResult, true);
  assert.equal(getState().characterRolls.records.length, recordCount);
});

test("theme resolution keeps per-character overrides independent and supports automatic defaults", () => {
  const preferences = {
    lastCharacterId: "sara-velaris",
    lastTab: { "sara-velaris": "melee" },
    themeOverrides: { aurelia: "teal-slate" },
    retainedField: "preserved",
  };
  assert.equal(resolveCharacterTheme("sara-velaris", null), "teal-slate");
  assert.equal(resolveCharacterTheme("aurelia", null), "wine-gold");
  assert.equal(resolveCharacterTheme("sara-velaris", preferences), "teal-slate");
  assert.equal(resolveCharacterTheme("aurelia", preferences), "teal-slate");
  assert.equal(getSelectedCharacterTheme("sara-velaris", preferences), "character");
  assert.equal(getSelectedCharacterTheme("aurelia", preferences), "teal-slate");
  const root = { dataset: {} };
  const meta = { content: "" };
  assert.equal(applyResolvedTheme("wine-gold", {
    documentElement: root,
    querySelector: () => meta,
  }), true);
  assert.equal(root.dataset.theme, "wine-gold");
  assert.equal(meta.content, "#090607");
  assert.equal(applyResolvedTheme("teal-slate", {
    documentElement: root,
    querySelector: () => meta,
  }), true);
  assert.equal(meta.content, "#101722");

  setRuntimeCharacterThemeOverride("sara-velaris", "wine-gold");
  assert.equal(resolveCharacterTheme("sara-velaris", preferences), "wine-gold");
  assert.equal(resolveCharacterTheme("aurelia", preferences), "teal-slate");
  clearRuntimeCharacterThemeOverride("sara-velaris");
});

test("theme preferences preserve unrelated fields and leave malformed storage untouched", () => {
  const values = new Map([[APP_PREFERENCES_KEY, JSON.stringify({
    lastCharacterId: "sara-velaris",
    lastTab: { "sara-velaris": "melee" },
    themeOverrides: { aurelia: "wine-gold" },
    futureOption: { enabled: true },
  })]]);
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  const loaded = readAppPreferences(storage);
  assert.equal(loaded.status, "loaded");
  assert.equal(saveAppPreferences({
    ...loaded.preferences,
    themeOverrides: {
      ...loaded.preferences.themeOverrides,
      "sara-velaris": "teal-slate",
    },
  }, storage).ok, true);
  const saved = readAppPreferences(storage);
  assert.equal(saved.preferences.lastCharacterId, "sara-velaris");
  assert.deepEqual(saved.preferences.lastTab, { "sara-velaris": "melee" });
  assert.deepEqual(saved.preferences.themeOverrides, {
    aurelia: "wine-gold",
    "sara-velaris": "teal-slate",
  });
  assert.deepEqual(saved.preferences.futureOption, { enabled: true });

  const malformed = "{";
  values.set(APP_PREFERENCES_KEY, malformed);
  assert.equal(readAppPreferences(storage).status, "invalid");
  assert.equal(values.get(APP_PREFERENCES_KEY), malformed);
});

test("priced Indomitable Spirit record-and-amend is atomic and requires timing confirmation", () => {
  openCharacterSession("sara-velaris", () => ({ status: "missing" }));
  const before = getState();
  const input = {
    kind: "ability-check",
    id: "athletics",
    rollMode: "normal",
    firstD20: "12",
  };
  const rejected = recordAndAmendCharacterRoll(input, "ll-monk:indomitable-spirit", {
    timingConfirmed: false,
  });
  assert.notEqual(rejected.status, "applied");
  assert.match(rejected.reason, /исход ещё не объявлен/);
  assert.equal(getState().characterRolls?.records?.length ?? 0, 0);
  assert.equal(getState().combat.ki.current, before.combat.ki.current);

  const applied = recordAndAmendCharacterRoll(input, "ll-monk:indomitable-spirit", {
    timingConfirmed: true,
  });
  assert.equal(applied.status, "applied");
  assert.equal(applied.record.total, 12 + applied.record.totalModifier);
  assert.equal(applied.record.appliedAmendments.length, 1);
  assert.equal(getState().characterRolls.records.length, 1);
  assert.equal(getState().combat.ki.current, before.combat.ki.current - 1);
});

test("saving-throw consequences distinguish no damage, Evasion, and DM-final damage", () => {
  openCharacterSession("sara-velaris", () => ({ status: "missing" }));
  const noDamageRoll = recordCharacterRoll({
    kind: "saving-throw", id: "dexterity", rollMode: "normal", firstD20: "14",
  }, { outcome: "success", askForDamage: true });
  assert.equal(noDamageRoll.status, "applied");
  const noDamage = resolveCharacterRollConsequence(
    noDamageRoll.record.id, "no-damage",
  );
  assert.equal(noDamage.status, "applied");
  assert.equal(noDamage.record.consequence.status, "resolved-none");

  const evasionRoll = recordCharacterRoll({
    kind: "saving-throw", id: "dexterity", rollMode: "normal", firstD20: "5",
  }, { outcome: "failure", askForDamage: true });
  assert.equal(evasionRoll.status, "applied");
  assert.equal(evasionRoll.record.featureSnapshot.evasionAvailable, true);
  const begin = resolveCharacterRollConsequence(evasionRoll.record.id, "has-damage");
  assert.equal(begin.status, "applied");
  updateState((draft) => {
    draft.combat.hp.temp = 2;
    return draft;
  });
  const beforeHp = getState().combat.hp.current;
  const applied = resolveCharacterRollConsequence(
    evasionRoll.record.id,
    "apply-to-character",
    { damage: "9", damageBasis: "full-effect", effectProfile: "save-half" },
  );
  assert.equal(applied.status, "applied");
  assert.equal(applied.record.consequence.finalDamage, 4);
  assert.equal(applied.record.consequence.evasionUsed, true);
  assert.equal(getState().combat.hp.current, beforeHp - 2);
  assert.equal(getState().combat.hp.temp, 0);
  const hpAfterFirstApplication = getState().combat.hp.current;
  const repeated = resolveCharacterRollConsequence(
    evasionRoll.record.id,
    "apply-to-character",
    { damage: "9", damageBasis: "full-effect", effectProfile: "save-half" },
  );
  assert.notEqual(repeated.status, "applied");
  assert.equal(getState().combat.hp.current, hpAfterFirstApplication);

  const failureOnlyRoll = recordCharacterRoll({
    kind: "saving-throw", id: "dexterity", rollMode: "normal", firstD20: "5",
  }, { outcome: "failure", askForDamage: true });
  resolveCharacterRollConsequence(failureOnlyRoll.record.id, "has-damage");
  const failureOnly = resolveCharacterRollConsequence(
    failureOnlyRoll.record.id,
    "tracked-elsewhere",
    { damage: "9", damageBasis: "full-effect", effectProfile: "failure-full" },
  );
  assert.equal(failureOnly.record.consequence.finalDamage, 9);
  assert.equal(failureOnly.record.consequence.evasionUsed, false);

  const dmFinalRoll = recordCharacterRoll({
    kind: "saving-throw", id: "dexterity", rollMode: "normal", firstD20: "20",
  }, { outcome: "success", askForDamage: true });
  resolveCharacterRollConsequence(dmFinalRoll.record.id, "has-damage");
  const dmFinal = resolveCharacterRollConsequence(
    dmFinalRoll.record.id,
    "tracked-elsewhere",
    { damage: "7", damageBasis: "dm-final" },
  );
  assert.equal(dmFinal.status, "applied");
  assert.equal(dmFinal.record.consequence.finalDamage, 7);
  assert.equal(dmFinal.record.consequence.evasionUsed, false);
});

test("unknown saving-throw outcome can be resumed and does not default to failure", () => {
  openCharacterSession("sara-velaris", () => ({ status: "missing" }));
  const created = recordCharacterRoll({
    kind: "saving-throw", id: "wisdom", rollMode: "normal", firstD20: "1",
  }, { askForDamage: true });
  assert.equal(created.status, "applied");
  assert.equal(created.record.manualOutcome, null);
  assert.equal(created.record.dcResult, null);
  assert.equal(created.record.consequence.status, "awaiting-outcome");
  const updated = correctCharacterRollOutcome(created.record.id, "success");
  assert.equal(updated.status, "applied");
  assert.equal(updated.record.manualOutcome, "success");
  assert.equal(updated.record.consequence.status, "awaiting-damage-decision");
});
