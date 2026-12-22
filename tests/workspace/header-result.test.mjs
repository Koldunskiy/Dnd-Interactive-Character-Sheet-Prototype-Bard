import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sara } from "../../data/sara.js";
import { hoistHeaderResult } from "../../scripts/workspace/header-result.js";
import { renderCommandWorkspace } from "../../scripts/render/render-command-workspace.js";
import { renderAttackWorkspace } from "../../scripts/render/render-attack-workspace.js";

const WRAP = '<div class="workspace-header-result" data-header-result="roll" aria-live="polite">' +
  '<span class="workspace-attack-result__label" data-roll-label>X</span>' +
  '<output data-roll-total>—</output><span data-roll-formula></span></div>';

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

function attackSession() {
  return {
    workspaceType: "attack",
    currentStep: "attack-input",
    currentStepKey: "attack-input:test",
    rawInputsByStep: { "attack-input:test": { rollMode: "normal", firstD20: "10" } },
    sequenceId: null,
    attackId: "attack-test",
    command: { titleRu: "Обычная атака" },
  };
}

function damageSession() {
  return {
    currentStep: "damage-input",
    currentStepKey: "damage-input:attack-test",
    attackId: "attack-test",
    rawInputsByStep: { "damage-input:attack-test": { damage1: "4", damage2: "6" } },
    selectedDamage: { attack: {
      id: "attack-test", critical: true, hitResult: "hit",
      profileSnapshot: { damageDice: "1d6", damageModifier: 3 },
    } },
  };
}

test("hoistHeaderResult moves the marked block into the header", () => {
  const view = {
    header: "<h2>T</h2>",
    body: `<form><section class="workspace-entry-result"><p>x</p>${WRAP}</section></form>`,
    footer: "F",
  };
  const out = hoistHeaderResult(view, { enabled: true });
  assert.equal(out.header, `<h2>T</h2>${WRAP}`);
  assert.doesNotMatch(out.body, /data-header-result/);
  assert.match(out.body, /<section class="workspace-entry-result"><p>x<\/p><\/section>/);
  assert.equal(out.footer, "F");
});

test("hoistHeaderResult is a no-op when disabled or by default", () => {
  const view = { header: "<h2>T</h2>", body: WRAP, footer: "" };
  assert.equal(hoistHeaderResult(view, { enabled: false }), view);
  assert.equal(hoistHeaderResult(view), view);
});

test("hoistHeaderResult is a no-op without a marked block", () => {
  const view = { header: "<h2>T</h2>", body: "<p>plain</p>", footer: "" };
  assert.equal(hoistHeaderResult(view, { enabled: true }), view);
});

test("hoistHeaderResult moves only the first marked block", () => {
  const second = WRAP.replace('"roll"', '"damage"');
  const view = { header: "H", body: `${WRAP}<hr>${second}`, footer: "" };
  const out = hoistHeaderResult(view, { enabled: true });
  assert.equal(out.header, `H${WRAP}`);
  assert.equal(out.body, `<hr>${second}`);
});

test("hoistHeaderResult ignores non-string markup", () => {
  const view = { header: null, body: WRAP, footer: "" };
  assert.equal(hoistHeaderResult(view, { enabled: true }), view);
  assert.equal(hoistHeaderResult(null, { enabled: true }), null);
});

for (const [name, extra] of [["normal d20 entry", {}], ["selected d20 entry", { d20InputMode: "selected" }]]) {
  test(`roll form marks its total block (${name})`, () => {
    const view = renderCommandWorkspace(rollSession(extra), structuredClone(sara));
    assert.match(view.body, /<div class="workspace-header-result" data-header-result="roll"[^>]*>[\s\S]*?data-roll-label[\s\S]*?data-roll-total[\s\S]*?data-roll-formula[\s\S]*?<\/div>/);
    const out = hoistHeaderResult(view, { enabled: true });
    assert.match(out.header, /data-header-result="roll"[\s\S]*?data-roll-total[\s\S]*?data-roll-formula/);
    assert.doesNotMatch(out.body, /data-roll-total|data-header-result/);
    assert.match(out.body, /name="firstD20"/);
    assert.match(out.body, /data-roll-validation/);
  });
}

test("attack form marks its result block and keeps status and validation in the body", () => {
  const view = renderAttackWorkspace(attackSession(), structuredClone(sara));
  assert.match(view.body, /<div class="workspace-header-result" data-header-result="attack"[^>]*>[\s\S]*?data-attack-total[\s\S]*?data-attack-formula[\s\S]*?<\/div>/);
  assert.match(view.body, /data-attack-status[\s\S]*?data-attack-validation/);
  const out = hoistHeaderResult(view, { enabled: true });
  assert.match(out.header, /workspace-task-heading/);
  assert.match(out.header, /data-header-result="attack"[\s\S]*?data-attack-total[\s\S]*?data-attack-formula/);
  assert.doesNotMatch(out.header, /data-attack-status/);
  assert.doesNotMatch(out.body, /data-attack-total|data-attack-formula|data-header-result/);
  assert.match(out.body, /data-die-picker="firstD20"/);
  assert.match(out.body, /data-attack-status[\s\S]*?data-attack-validation/);
});

test("damage form marks its result block and keeps the preview message in the body", () => {
  const view = renderAttackWorkspace(damageSession(), structuredClone(sara));
  assert.match(view.body, /<div class="workspace-header-result" data-header-result="damage"[^>]*>[\s\S]*?data-damage-total[\s\S]*?data-damage-formula[\s\S]*?<\/div>/);
  const out = hoistHeaderResult(view, { enabled: true });
  assert.match(out.header, /data-header-result="damage"[\s\S]*?data-damage-total[\s\S]*?data-damage-formula/);
  assert.doesNotMatch(out.body, /data-damage-total|data-damage-formula|data-header-result/);
  assert.match(out.body, /data-workspace-damage-preview/);
  assert.match(out.body, /data-die-picker="damage1"/);
  assert.match(out.body, /data-die-picker="damage2"/);
});

test("view.js hoists the result only into the Sara task dock", () => {
  const view = readFileSync("scripts/workspace/view.js", "utf8");
  assert.match(view, /import \{ hoistHeaderResult \} from "\.\/header-result\.js";/);
  assert.match(view, /const view = hoistHeaderResult\(rawView, \{\s*enabled: getWorkspaceHost\(\)\?\.matches\?\.\("\[data-sara-task-dock\]"\) === true,?\s*\}\);/);
  assert.match(view, /renderWorkspaceHost\(\{\s*\.\.\.view,/);
});

test("styles: Sara task dock header result layout and compact panel", () => {
  const css = readFileSync("styles/sara-ux-v11-commands.css", "utf8");
  const D = "body.sara-ux.sara-ux.sara-ux.sx-v11.sx-v12 .sara-task-dock[data-sara-task-dock]";
  const R = `${D} [data-workspace-header] > .workspace-header-result`;
  const block = (selector) => {
    const start = css.indexOf(`${selector} {`);
    assert.ok(start >= 0, `missing rule: ${selector}`);
    return css.slice(start).match(/\{([^}]*)\}/)[1];
  };
  assert.match(block(`${D} .workspace-resources`), /display:\s*none;/);
  assert.ok(css.includes(`${D} .sara-hud__secondary,`));
  assert.ok(css.includes(`${D} .sara-hud__turn-chips,`));
  assert.ok(css.includes(`${D} .sara-hud__effects,`));
  assert.match(block(`${D} .die-picker__face`), /min-height:\s*44px;/);
  assert.match(block(`${D} [data-workspace-header]:has(> .workspace-header-result)`), /display:\s*grid;[\s\S]*grid-template-columns:\s*minmax\(0, 1fr\) max-content;/);
  assert.match(block(R), /grid-column:\s*2;/);
  assert.match(block(`${R}::before`), /content:\s*"ИТОГ";/);
  assert.match(block(`${R}[data-header-result="attack"]::before`), /content:\s*"АТАКА";/);
  assert.match(block(`${R}[data-header-result="damage"]::before`), /content:\s*"УРОН";/);
  assert.match(block(`${R} output`), /font-size:\s*56px;/);
  assert.match(block(`${D}:has(.workspace-attack-result--good) [data-workspace-header] > .workspace-header-result`), /--wr-tone:\s*var\(--sx-accent2\);/);
  assert.match(block(`${D}:has(.workspace-attack-result--bad) [data-workspace-header] > .workspace-header-result`), /--wr-tone:\s*var\(--sx-danger-text\);/);
});

test("styles: the marked block is layout-transparent outside the hoisted header", () => {
  const css = readFileSync("styles/action-workspace.css", "utf8");
  assert.match(css, /\.workspace-header-result\s*\{\s*display:\s*contents;\s*\}/);
});
