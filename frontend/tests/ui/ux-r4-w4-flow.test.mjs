import test from "node:test";
import assert from "node:assert/strict";
import { sara } from "../../data/sara.js";
import { renderAttackWorkspace } from "../../scripts/render/render-attack-workspace.js";
import { renderBattleConsole } from "../../scripts/render/render-battle-console.js";
import { getSaraBattleCommandRegistry } from "../../scripts/battle/command-registry.js";
import { hasUsableStrike } from "../../scripts/workspace/strike-choices.js";

const attackSession = {
  workspaceType: "attack",
  currentStep: "attack-input",
  currentStepKey: "attack-input:r4",
  rawInputsByStep: { "attack-input:r4": { firstD20: "10" } },
  attackId: "attack-r4",
  command: { titleRu: "Обычная атака" },
};

test("R4-W4 attack input has no advantage controls and no separate-action button", () => {
  const view = renderAttackWorkspace(attackSession, structuredClone(sara));
  assert.doesNotMatch(view.body, /attack-mode-|Преимущество|Помеха|secondD20/);
  assert.match(view.body, /name="rollMode" value="normal"/);
  assert.doesNotMatch(`${view.body}${view.footer}`, /attack-separate-action|дополнительное действие/);
});

test("R4-W4 turn budget renders action, bonus and reaction chips", () => {
  const character = structuredClone(sara);
  character.battleConsole = { current: { id: "b", phase: "own-turn", ownTurnNumber: 1, ownTurnId: "t1" }, history: [] };
  const markup = renderBattleConsole(character);
  for (const kind of ["action", "bonus", "reaction"]) {
    assert.match(markup, new RegExp(`combat-budget__item--${kind} is-available`));
  }
});

test("R4-W4 bonus unarmed strike requires a recorded Attack action this turn", () => {
  const character = structuredClone(sara);
  character.battleConsole = { current: { id: "b", phase: "own-turn", ownTurnNumber: 1, ownTurnId: "t1" }, history: [] };
  const find = (state) => getSaraBattleCommandRegistry(state).find((entry) => entry.id === "bonus-unarmed");
  const before = find(character);
  assert.equal(before.availability.enabled, false);
  assert.match(before.availability.reasonRu, /Атака/);
  character.monk.combatAssistant ??= {};
  character.monk.combatAssistant.activeSequences = [{
    id: "s1", kind: "attack-action", ownTurnId: "t1", turnMarker: 1, status: "closed",
    resolvedAttacks: [{ profileId: "unarmed", hitResult: "hit" }],
  }];
  assert.equal(find(character).availability.enabled, true);
  character.monk.combatAssistant.activeSequences[0].ownTurnId = "other-turn";
  assert.equal(find(character).availability.enabled, false);
  character.monk.combatAssistant.activeSequences[0].ownTurnId = "t1";
  character.monk.combatAssistant.activeSequences[0].resolvedAttacks =
    [{ profileId: "longsword", profileSnapshot: { martialArtsEligible: false }, hitResult: "hit" }];
  assert.equal(find(character).availability.enabled, false);
});

test("R4-W4 strike technique is skipped only when nothing can be paid", () => {
  const character = structuredClone(sara);
  const attack = { id: "a", profileId: "unarmed", hitResult: "hit" };
  const sequence = { id: "s", kind: "attack-action" };
  character.combat.ki.current = 0;
  character.combat.practiced.current = 0;
  assert.equal(hasUsableStrike(character, sequence, attack), false);
  character.combat.ki.current = 3;
  assert.equal(hasUsableStrike(character, sequence, attack), true);
});
