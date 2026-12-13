import test from "node:test";
import assert from "node:assert/strict";
import { sara } from "../../data/sara.js";
import { openCharacterSession, getSessionContext, getState } from "../../scripts/state.js";
import { executeBattleCommand } from "../../scripts/battle/battle-commands.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import { getSaraHudModel, renderSaraHud, renderSaraQuickActions } from "../../scripts/render/sara-hud.js";
import { renderBattleConsole } from "../../scripts/render/render-battle-console.js";

test("V11 combat HUD preserves meters and adds Ki segments and quick action controls", () => {
  const state = structuredClone(sara);
  state.combat.hp.current = 25;
  state.combat.hp.temp = 4;
  const model = getSaraHudModel(state, getDerivedStats(state));
  model.ki = { current: 3, maximum: 5 };
  const markup = renderSaraHud(model, {
    quickActionsMarkup: renderSaraQuickActions({ hp: 25 }),
  });
  assert.match(markup, /role="meter" aria-label="ХП" aria-valuemin="0" aria-valuemax="\d+" aria-valuenow="25"/);
  assert.match(markup, /role="meter" aria-label="Ци"/);
  assert.equal((markup.match(/class="sara-hud__segments"/g) ?? []).length, 1);
  const segmentStart = markup.indexOf('<span class="sara-hud__segments"');
  const segmentEnd = markup.indexOf("</span></div>", segmentStart);
  const segmentBlock = markup.slice(segmentStart, segmentEnd);
  assert.equal((segmentBlock.match(/<span class="(?:is-filled|)"/g) ?? []).length, 5);
  assert.equal((segmentBlock.match(/is-filled/g) ?? []).length, 3);
  assert.match(markup, /data-battle-incoming-direct[^>]*aria-label="Получить урон"/);
  assert.match(markup, /data-battle-command-open="external-healing"[^>]*aria-label="Получить лечение"/);

  const noSegments = renderSaraHud({ ...model, ki: { current: 40, maximum: 41 } });
  assert.doesNotMatch(noSegments, /sara-hud__segments/);
  assert.equal((markup.match(/class="sara-hud__tile(?: |")/g) ?? []).length, 5);
});

test("V11 outside console has skill chips, rest cards, abilities and no undefined", () => {
  globalThis.window = { confirm: () => true, scrollY: 0, scrollTo() {}, addEventListener() {}, localStorage: new Map() };
  globalThis.CustomEvent = class CustomEvent { constructor(type, options = {}) { this.type = type; this.detail = options.detail; } };
  globalThis.HTMLDialogElement = class HTMLDialogElement {
    constructor() { this.hidden = false; this.open = false; }
    showModal() { this.open = true; }
    close() { this.open = false; }
  };
  globalThis.document = {
    dispatchEvent() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    getElementById() { return null; },
    body: { style: {} },
  };
  openCharacterSession("sara-velaris", () => ({ status: "missing" }));
  const state = structuredClone(getState());
  state.battleConsole = { ...(state.battleConsole ?? {}), current: null };
  const owner = getSessionContext();
  const markup = renderBattleConsole(state, {
    panel: "home",
    ownerKey: JSON.stringify([owner.characterId, owner.sessionGeneration]),
  });
  assert.equal((markup.match(/data-battle-roll-shortcut="ability-check"/g) ?? []).length, 6);
  assert.equal((markup.match(/outside-rest-card/g) ?? []).length, 2);
  assert.match(markup, /data-rest-kind="short"/);
  assert.match(markup, /data-rest-kind="long"/);
  assert.match(markup, /Расовые заклинания/);
  assert.match(markup, /Умения/);
  assert.doesNotMatch(markup, /Перемещение/);
  assert.doesNotMatch(markup, /undefined/);
});
