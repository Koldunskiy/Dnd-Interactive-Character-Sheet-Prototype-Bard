import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sara } from "../../data/sara.js";
import { getState, openCharacterSession } from "../../scripts/state.js";
import { calculateCharacterRoll } from "../../scripts/rolls/character-roll.js";
import { amendCharacterRoll, recordCharacterRoll } from "../../scripts/rolls/roll-commands.js";
import { renderCommandWorkspace } from "../../scripts/render/render-command-workspace.js";
import { renderAttackWorkspace } from "../../scripts/render/render-attack-workspace.js";
import { setHeaderResultState } from "../../scripts/render/header-result-state.js";

const SAVE = {
  ok: true, ability: "dexterity", savingThrow: "dexterity", label: "Спасбросок: Ловкость",
  totalModifier: 7, sources: [{ id: "ability-modifier", label: "Ловкость", value: 7 }],
  evasionAvailable: false,
};
const CHECK = {
  ok: true, ability: "charisma", label: "Обман", totalModifier: 13,
  sources: [{ id: "ability-modifier", label: "Харизма", value: 13 }],
};
const roll = (kind, firstD20, extra = {}) => ({
  kind, rollMode: "normal", firstD20: String(firstD20), ...extra,
});

test("criticalRule: natural 20 gives total 20 without modifiers", () => {
  const result = calculateCharacterRoll(roll("ability-check", 20), CHECK, { criticalRule: true });
  assert.equal(result.ok, true);
  assert.equal(result.total, 20);
  assert.equal(result.chosenD20, 20);
  assert.equal(result.totalModifier, 13);
  assert.equal(result.naturalRule, "critical-success");
});

test("criticalRule: natural 1 gives total 1 without modifiers", () => {
  const result = calculateCharacterRoll(roll("saving-throw", 1), SAVE, { criticalRule: true });
  assert.equal(result.ok, true);
  assert.equal(result.total, 1);
  assert.equal(result.chosenD20, 1);
  assert.equal(result.totalModifier, 7);
  assert.equal(result.naturalRule, "critical-failure");
});

test("criticalRule leaves other values and the result shape unchanged", () => {
  const result = calculateCharacterRoll(roll("ability-check", 14), CHECK, { criticalRule: true });
  assert.equal(result.total, 27);
  assert.equal("naturalRule" in result, false);
});

test("without criticalRule natural values still add the modifier", () => {
  for (const options of [undefined, {}, { criticalRule: false }]) {
    const result = calculateCharacterRoll(roll("ability-check", 20), CHECK, options);
    assert.equal(result.total, 33);
    assert.equal("naturalRule" in result, false);
  }
});

test("criticalRule decides the difficulty result for natural values", () => {
  const success = calculateCharacterRoll(roll("saving-throw", 20, { dc: "40" }), SAVE, { criticalRule: true });
  assert.equal(success.dcResult, true);
  const failure = calculateCharacterRoll(roll("saving-throw", 1, { dc: "1" }), SAVE, { criticalRule: true });
  assert.equal(failure.dcResult, false);
  const ordinary = calculateCharacterRoll(roll("saving-throw", 14, { dc: "20" }), SAVE, { criticalRule: true });
  assert.equal(ordinary.dcResult, true);
});

test("criticalRule applies to the die chosen by advantage", () => {
  const result = calculateCharacterRoll(
    roll("saving-throw", 5, { rollMode: "advantage", secondD20: "20" }), SAVE, { criticalRule: true },
  );
  assert.equal(result.chosenD20, 20);
  assert.deepEqual(result.rawD20Rolls, [5, 20]);
  assert.equal(result.total, 20);
  assert.equal(result.naturalRule, "critical-success");
});

test("recorded panel rolls apply the critical rule", () => {
  openCharacterSession("sara-velaris", () => ({ status: "missing" }));
  const success = recordCharacterRoll({
    kind: "ability-check", id: "persuasion", rollMode: "normal", firstD20: "20",
  });
  assert.equal(success.status, "applied");
  assert.equal(success.record.total, 20);
  assert.equal(success.record.chosenD20, 20);
  assert.equal(success.record.naturalRule, "critical-success");
  const failure = recordCharacterRoll({
    kind: "saving-throw", id: "dexterity", rollMode: "normal", firstD20: "1",
  });
  assert.equal(failure.status, "applied");
  assert.equal(failure.record.total, 1);
  assert.equal(failure.record.naturalRule, "critical-failure");
  const ordinary = recordCharacterRoll({
    kind: "ability-check", id: "athletics", rollMode: "normal", firstD20: "13",
  });
  assert.equal(ordinary.status, "applied");
  assert.equal(ordinary.record.total, 13 + ordinary.record.totalModifier);
  assert.equal("naturalRule" in ordinary.record, false);
});

test("amendments do not change a critical result", () => {
  openCharacterSession("sara-velaris", () => ({ status: "missing" }));
  const startingKi = getState().combat.ki.current;
  const low = recordCharacterRoll({
    kind: "ability-check", id: "persuasion", rollMode: "normal", firstD20: "1",
  });
  assert.equal(low.status, "applied");
  const mantle = amendCharacterRoll(low.record.id, "ll-monk:mantle-of-courtesy");
  assert.notEqual(mantle.status, "applied");
  assert.match(mantle.reason, /Критический результат/);
  const high = recordCharacterRoll({
    kind: "ability-check", id: "athletics", rollMode: "normal", firstD20: "20",
  });
  assert.equal(high.status, "applied");
  const spirit = amendCharacterRoll(high.record.id, "ll-monk:indomitable-spirit");
  assert.notEqual(spirit.status, "applied");
  assert.match(spirit.reason, /Критический результат/);
  assert.equal(getState().combat.ki.current, startingKi);
  const stored = getState().characterRolls.records.find((entry) => entry.id === low.record.id);
  assert.equal(stored.total, 1);
  assert.deepEqual(stored.appliedAmendments, []);
});

function rollSession(extra = {}) {
  return {
    scenarioId: "character-roll",
    currentStep: "command-input",
    currentStepKey: "command-input:character-roll",
    rawInputsByStep: {
      "command-input:character-roll": {
        kind: "saving-throw", id: "dexterity", rollMode: "normal", firstD20: "14", ...extra,
      },
    },
    command: { titleRu: "Проверка или спасбросок" },
  };
}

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

test("roll form carries the chip and tone hooks in the marked block", () => {
  for (const extra of [{}, { d20InputMode: "selected" }]) {
    const view = renderCommandWorkspace(rollSession(extra), structuredClone(sara));
    assert.match(view.body, /<div class="workspace-header-result" data-header-result="roll" data-tone="" aria-live="polite">[\s\S]*?data-roll-formula[\s\S]*?<span class="workspace-header-result__chip" data-roll-chip><\/span>[\s\S]*?<\/div>/);
  }
});

test("attack natural 20 shows 20 without modifiers and a КРИТ chip", () => {
  const view = renderAttackWorkspace(attackSession("20"), structuredClone(sara));
  assert.match(view.body, /<div class="workspace-header-result" data-header-result="attack" data-tone="crit">/);
  assert.match(view.body, /data-attack-total aria-live="polite">20<\/output>/);
  assert.match(view.body, /data-attack-formula>без модификаторов<\/span>/);
  assert.match(view.body, /<span class="workspace-header-result__chip" data-attack-chip>КРИТ<\/span>/);
  assert.doesNotMatch(view.body, /data-attack-total[^>]*>КРИТ</);
  assert.match(view.footer, /Критическое попадание/);
});

test("attack natural 1 shows 1 without modifiers and a ПРОМАХ chip", () => {
  const view = renderAttackWorkspace(attackSession("1"), structuredClone(sara));
  assert.match(view.body, /<div class="workspace-header-result" data-header-result="attack" data-tone="fail">/);
  assert.match(view.body, /data-attack-total aria-live="polite">1<\/output>/);
  assert.match(view.body, /data-attack-formula>без модификаторов<\/span>/);
  assert.match(view.body, /<span class="workspace-header-result__chip" data-attack-chip>ПРОМАХ<\/span>/);
  assert.doesNotMatch(view.body, /data-attack-total[^>]*>ПРОМАХ</);
});

test("attack ordinary roll has an empty chip and no tone", () => {
  const view = renderAttackWorkspace(attackSession("14"), structuredClone(sara));
  assert.match(view.body, /<div class="workspace-header-result" data-header-result="attack" data-tone="">/);
  assert.match(view.body, /data-attack-formula><\/span>/);
  assert.match(view.body, /<span class="workspace-header-result__chip" data-attack-chip><\/span>/);
  assert.doesNotMatch(view.body, />КРИТ<|>ПРОМАХ</);
});

function fakeRoot() {
  const chip = { textContent: "old" };
  const result = { dataset: { tone: "old" } };
  return {
    chip,
    result,
    querySelector(selector) {
      if (selector === "[data-roll-chip]") return chip;
      if (selector === '[data-header-result="roll"]') return result;
      return null;
    },
  };
}

test("setHeaderResultState writes the chip text and the tone", () => {
  const root = fakeRoot();
  setHeaderResultState(root, "roll", "КРИТ · УСПЕХ", "crit");
  assert.equal(root.chip.textContent, "КРИТ · УСПЕХ");
  assert.equal(root.result.dataset.tone, "crit");
  setHeaderResultState(root, "roll", "", "");
  assert.equal(root.chip.textContent, "");
  assert.equal(root.result.dataset.tone, "");
});

test("setHeaderResultState tolerates missing nodes", () => {
  assert.doesNotThrow(() => setHeaderResultState(null, "roll", "x", "crit"));
  assert.doesNotThrow(() => setHeaderResultState({ querySelector: () => null }, "attack", "x", "crit"));
  assert.doesNotThrow(() => setHeaderResultState({}, "attack", "x", "crit"));
});

const read = (path) => readFileSync(path, "utf8");

test("critical rule is wired to the roll panel and its previews", () => {
  assert.match(read("scripts/rolls/character-roll.js"), /calculateCharacterRoll\(input, breakdown, \{ criticalRule = false \} = \{\}\)/);
  assert.match(read("scripts/rolls/roll-commands.js"), /calculateCharacterRoll\(input, breakdown, \{ criticalRule: true \}\)/);
  assert.match(read("scripts/rolls/roll-commands.js"), /if \(record\.naturalRule\) \{\s*return \{ ok: false, reason: "Критический результат не меняется поправками\." \};\s*\}/);
  assert.match(read("scripts/render/render-command-workspace.js"), /calculateCharacterRoll\(getRollPreviewInput\(draft\), breakdown, \{ criticalRule: true \}\)/);
});

test("header result state is updated by the roll and attack previews", () => {
  assert.match(read("scripts/render/render-command-workspace.js"), /import \{ setHeaderResultState \} from "\.\/header-result-state\.js";/);
  assert.match(read("scripts/render/render-command-workspace.js"), /setHeaderResultState\(root, "roll", /);
  assert.match(read("scripts/render/render-attack-workspace.js"), /import \{ setHeaderResultState \} from "\.\/header-result-state\.js";/);
  const attackPreview = read("scripts/render/render-attack-workspace.js")
    .match(/setHeaderResultState\(root, "attack", /g) ?? [];
  assert.equal(attackPreview.length, 2);
});

test("incoming saving throws do not use the critical rule", () => {
  for (const path of [
    "scripts/rolls/saving-throw-flow.js",
    "scripts/actions/incoming-event.js",
    "scripts/rolls/incoming-save-amendment.js",
  ]) {
    assert.doesNotMatch(read(path), /criticalRule/, path);
  }
});

const D = "body.sara-ux.sara-ux.sara-ux.sx-v11.sx-v12 .sara-task-dock[data-sara-task-dock]";
const R = `${D} [data-workspace-header] > .workspace-header-result`;
const blockIn = (text, selector) => {
  const start = text.indexOf(`${selector} {`);
  assert.ok(start >= 0, `missing rule: ${selector}`);
  return text.slice(start).match(/\{([^}]*)\}/)[1];
};

test("styles: result tone, chip and panel polish", () => {
  const css = readFileSync("styles/sara-ux-v11-commands.css", "utf8");
  assert.doesNotMatch(css, /\[data-attack-total\]\s*\{[^}]*font-size:\s*34px/);
  assert.match(blockIn(css, R), /border-left:\s*2px solid var\(--wr-tone, var\(--sx-accent2\)\);/);
  assert.match(blockIn(css, `${R} output`), /color:\s*var\(--wr-tone, var\(--sx-accent2\)\);/);
  assert.match(blockIn(css, `${R}::before`), /text-transform:\s*uppercase;/);
  assert.match(blockIn(css, `${R}[data-tone="crit"]`), /--wr-tone:\s*var\(--sx-accent\);/);
  assert.match(blockIn(css, `${R}[data-tone="fail"]`), /--wr-tone:\s*var\(--sx-danger-text\);/);
  assert.match(blockIn(css, `${R} .workspace-header-result__chip`), /border-radius:\s*999px;/);
  assert.match(blockIn(css, `${R} .workspace-header-result__chip:empty`), /display:\s*none;/);
  assert.match(blockIn(css, `${D} .workspace-roll-selected-label`), /display:\s*none;/);
  assert.match(blockIn(css, `${D} .workspace-roll-result`), /border:\s*0;/);
  assert.match(blockIn(css, `${D} .action-workspace__header`), /linear-gradient\(/);
  assert.match(blockIn(css, `${D} .die-picker__input:checked + .die-picker__face`), /box-shadow:/);
});

test("styles: compact layout for short screens", () => {
  const css = readFileSync("styles/sara-ux-v11-commands.css", "utf8");
  const start = css.indexOf("@media (max-height: 720px) {");
  assert.ok(start >= 0, "missing compact media block");
  const media = css.slice(start);
  assert.match(blockIn(media, `${D} .sara-hud__primary`), /grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\);/);
  assert.match(blockIn(media, `${D} .sara-hud__primary:has(.sara-hud__temp)`), /grid-template-columns:\s*minmax\(0, 1fr\);/);
  assert.match(blockIn(media, `${D} .sara-hud__resource`), /padding:\s*6px 8px;/);
  assert.match(blockIn(media, `${D} .sara-hud__resource--ki .sara-hud__track`), /height:\s*6px;/);
  assert.match(blockIn(media, `${D} .workspace-nav button`), /min-height:\s*40px;/);
  assert.match(blockIn(media, `${R} output`), /font-size:\s*44px;/);
  assert.match(blockIn(media, `${D} .die-picker__face`), /min-height:\s*42px;/);
  assert.match(blockIn(media, `${D} .workspace-task-actions button`), /min-height:\s*44px;/);
});
