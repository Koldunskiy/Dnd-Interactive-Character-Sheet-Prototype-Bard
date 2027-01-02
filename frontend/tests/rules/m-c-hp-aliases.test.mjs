import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { character as aurelia } from "../../data/character.js";
import { edvin } from "../../data/edvin.js";
import { sara } from "../../data/sara.js";
import { BARD_RULESET_ID, GENERIC_RULESET_ID } from "../../scripts/rules/ruleset-catalog.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import { createActionHandlers } from "../../scripts/action-handlers.js";
import { getSaraHudModel } from "../../scripts/render/sara-hud.js";
import { renderQuickStats } from "../../scripts/render/render-sidebar.js";
import { renderMeleePanel } from "../../scripts/render/render-melee.js";

beforeEach((context) => {
  const fetch = globalThis.fetch;
  globalThis.fetch = () => { throw new Error("Unexpected network in M-C unit tests"); };
  context.after(() => { globalThis.fetch = fetch; });
});

function cases() {
  const bard = structuredClone(aurelia);
  bard.profile.rulesetId = BARD_RULESET_ID;
  const generic = structuredClone(aurelia);
  generic.profile.rulesetId = GENERIC_RULESET_ID;
  const legacy = structuredClone(aurelia);
  delete legacy.profile.rulesetId;
  return [bard, structuredClone(edvin), structuredClone(sara), generic, legacy];
}

test("M-07 every derived result omits the three legacy HP properties", () => {
  for (const character of cases()) {
    const derived = getDerivedStats(character);
    for (const key of ["maxHp", "maxHpLegacy", "currentHp"]) {
      assert.equal(Object.hasOwn(derived, key), false, key);
      assert.equal(Object.hasOwn(JSON.parse(JSON.stringify(derived)), key), false, key);
    }
    assert.equal(Number.isFinite(derived.maxHitPoints), true);
    assert.equal(Number.isFinite(derived.currentHitPoints), true);
    assert.ok(derived.currentHitPoints >= 0);
    assert.ok(derived.currentHitPoints <= derived.maxHitPoints);
    const model = getSaraHudModel(character, derived);
    assert.equal(model.maxHp, derived.maxHitPoints);
    assert.equal(model.hp, derived.currentHitPoints);
  }
});

test("M-07 HP actions use canonical maxima for all character calculation paths", () => {
  const handlers = createActionHandlers({ resetState() {} });
  for (const character of cases()) {
    const maximum = getDerivedStats(character).maxHitPoints;
    character.combat.hp.current = 0;
    character.combat.hp.temp = 9;
    handlers["hp-reset"](character);
    assert.equal(character.combat.hp.current, maximum);
    assert.equal(character.combat.hp.temp, 0);
    handlers["hp-change"](character, { dataset: { delta: String(-maximum - 1) } });
    assert.equal(character.combat.hp.current, 0);
    character.ui.hpAdjustAmount = maximum + 100;
    handlers["hp-apply-heal"](character);
    assert.equal(character.combat.hp.current, maximum);
    character.combat.hp.temp = 3;
    character.ui.hpAdjustAmount = 5;
    handlers["hp-apply-damage"](character);
    assert.equal(character.combat.hp.current, maximum - 2);
    assert.equal(character.combat.hp.temp, 0);
  }
});

function withElement(id, fn) {
  const previous = globalThis.document;
  const element = { innerHTML: "" };
  globalThis.document = { getElementById: (key) => key === id ? element : null };
  try { fn(element); }
  finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
}

test("M-07 sidebar keeps zero canonical HP and does not read alias-only data", () => {
  withElement("quickStats", (element) => {
    renderQuickStats({}, { currentHitPoints: 0, maxHitPoints: 0, currentHp: 88, maxHp: 99 });
    assert.match(element.innerHTML, /0 \/ 0/);
    renderQuickStats({}, { currentHp: 88, maxHp: 99 });
    assert.match(element.innerHTML, /— \/ —/);
    assert.doesNotMatch(element.innerHTML, /88 \/ 99/);
  });
});

test("M-07 legacy melee HP card no longer accepts a derived maxHp fallback", () => {
  withElement("meleePanel", (element) => {
    renderMeleePanel({ profile: { id: "mc-unregistered" }, combat: { hp: { current: 0 } } }, { maxHp: 99 });
    assert.match(element.innerHTML, /resource-card-value">0\/0</);
    assert.doesNotMatch(element.innerHTML, /resource-card-value">0\/99</);
  });
});

function scripts(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? scripts(path) : entry.name.endsWith(".js") ? [path] : [];
  });
}

test("M-07 explicit derived HP alias accesses are absent from production sources", () => {
  const root = fileURLToPath(new URL("../../scripts/", import.meta.url));
  const access = /\bderived(?:Base)?\s*(?:(?:\?\.|\.)\s*(?:maxHpLegacy|maxHp|currentHp)\b|(?:\?\.)?\s*\[\s*["'](?:maxHpLegacy|maxHp|currentHp)["']\s*\])/;
  for (const path of scripts(root)) assert.equal(access.test(readFileSync(path, "utf8")), false, path);
});
