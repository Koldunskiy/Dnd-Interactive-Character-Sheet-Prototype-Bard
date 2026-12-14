import test from "node:test";
import assert from "node:assert/strict";
import { sara } from "../../data/sara.js";
import { executeBattleCommand } from "../../scripts/battle/battle-commands.js";
import { openCharacterSession, getSessionContext, getState } from "../../scripts/state.js";
import { renderBattleConsole } from "../../scripts/render/render-battle-console.js";
import { getSaraHudModel, renderSaraHud } from "../../scripts/render/sara-hud.js";
import { openIncomingAttack, getActiveWorkspaceSession } from "../../scripts/workspace/controller.js";

function setupBattle() {
  const storage = new Map();
  globalThis.window = { confirm: () => true, scrollY: 0, scrollTo() {}, addEventListener() {}, localStorage: {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: (key) => storage.delete(key),
  } };
  globalThis.CustomEvent = class CustomEvent {
    constructor(type, options = {}) { this.type = type; this.detail = options.detail; }
  };
  globalThis.HTMLDialogElement = class HTMLDialogElement {
    constructor() { this.hidden = false; this.dataset = {}; this.style = { setProperty() {}, removeProperty() {}, ...{} }; }
    addEventListener() {}
    matches() { return false; }
    querySelector() { return null; }
    querySelectorAll() { return []; }
    contains() { return true; }
    toggleAttribute() {}
    showModal() { this.open = true; }
    close() { this.open = false; }
  };
  const dialog = new globalThis.HTMLDialogElement();
  globalThis.document = {
    dispatchEvent() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    getElementById: (id) => id === "actionWorkspaceRoot" ? dialog : null,
    body: { style: {} },
  };
  openCharacterSession("sara-velaris", () => ({ status: "missing" }));
  executeBattleCommand("start-battle", { rawD20: "10" });
  return getSessionContext();
}

function markupFor(state, owner) {
  return renderBattleConsole(state, {
    panel: "home",
    ownerKey: JSON.stringify([owner.characterId, owner.sessionGeneration]),
  });
}

test("combat quick actions are present in every phase", () => {
  const owner = setupBattle();
  const waiting = structuredClone(getState());
  const phases = [];
  const outside = structuredClone(sara);
  outside.battleConsole = { ...(outside.battleConsole ?? {}), current: null };
  phases.push(outside);
  phases.push(waiting);
  const ownTurn = structuredClone(getState());
  ownTurn.battleConsole.current.phase = "own-turn";
  phases.push(ownTurn);
  const paused = structuredClone(waiting);
  paused.battleConsole.current.phase = "paused";
  phases.push(paused);

  for (const state of phases) {
    const markup = markupFor(state, owner);
    assert.match(markup, /data-battle-incoming-direct[^>]*aria-label="Получить урон"/);
    assert.match(markup, /data-battle-command-open="external-healing"[^>]*aria-label="Получить лечение"/);
  }
});

test("quick actions open direct damage and active workspaces disable them", () => {
  const owner = setupBattle();
  const state = structuredClone(sara);
  executeBattleCommand("begin-own-turn");
  const markup = markupFor(getState(), owner);
  assert.match(markup, /data-battle-incoming-direct/);

  const directResult = openIncomingAttack(null, { mode: "direct-damage" });
  assert.equal(directResult.ok, true);
  assert.ok(getActiveWorkspaceSession());
  const blocked = markupFor(getState(), owner);
  assert.match(blocked, /data-battle-incoming-direct[^>]*disabled title="Сначала закройте открытую панель"/);
  assert.match(blocked, /data-battle-command-open="external-healing"[^>]*disabled title="Сначала закройте открытую панель"/);
});

test("own-turn budget adds movement chip and HUD keeps the restored reaction tile", () => {
  setupBattle();
  executeBattleCommand("begin-own-turn");
  const owner = getSessionContext();
  const markup = markupFor(getState(), owner);
  assert.match(markup, /combat-budget__item[^>]*>[\s\S]*?Действие/);
  assert.match(markup, /Бонусное/);
  assert.doesNotMatch(markup, /Перемещение/);
  const status = markup.slice(markup.indexOf('<aside data-sara-combat-status'), markup.indexOf("</aside>"));
  assert.match(status, /Реакция/);
});

test("HUD zero HP banner is opt-in and quick heal becomes primary", () => {
  const model = { hp: 0, maxHp: 134, tempHp: 0, ki: { current: 17, maximum: 17 }, effects: [] };
  assert.doesNotMatch(renderSaraHud(model, { section: "resources" }), /Сара без сознания/);
  assert.match(renderSaraHud(model, { section: "resources", showZeroHpBanner: true }),
    /<p class="sara-hud__zero" role="status">0 ХП: Сара без сознания\. Лечение возвращает сознание\.<\/p>/);
  assert.doesNotMatch(renderSaraHud({ ...model, hp: 1 }, {
    section: "resources", showZeroHpBanner: true,
  }), /Сара без сознания/);
  const quick = renderSaraHud(model, {
    section: "resources",
    showZeroHpBanner: true,
    quickActionsMarkup: `<button class="btn btn--primary sara-quick-actions__heal">+ Лечение</button>`,
  });
  assert.match(quick, /btn--primary/);
});

test("D.2 single end-battle control in outside, waiting and own-turn", () => {
  const outside = structuredClone(sara);
  outside.battleConsole = { ...(outside.battleConsole ?? {}), current: null };
  const owner = setupBattle();
  const waiting = structuredClone(getState());
  const ownTurn = structuredClone(waiting);
  ownTurn.battleConsole.current.phase = "own-turn";
  for (const state of [outside, waiting, ownTurn]) {
    const markup = markupFor(state, owner);
    assert.ok((markup.match(/data-sara-end-battle/g) ?? []).length <= 1);
  }
});

test("D.3 zero HP attack card warns without disabling attack", () => {
  setupBattle();
  executeBattleCommand("begin-own-turn");
  const zero = structuredClone(getState());
  zero.combat.hp.current = 0;
  const markup = markupFor(zero, getSessionContext());
  assert.match(markup, /battle-home-action__warning[^>]*>0 ХП</);
  const attackCard = markup.match(/<button[^>]*data-battle-command-open="normal-attack"[\s\S]*?<\/button>/)?.[0] ?? "";
  assert.doesNotMatch(attackCard, /\bdisabled\b/);

  const alive = structuredClone(zero);
  alive.combat.hp.current = 1;
  assert.doesNotMatch(markupFor(alive, getSessionContext()), /battle-home-action__warning/);
});

test("H1 zero HP banner is included only in resources", () => {
  const model = {
    hp: 0,
    maxHp: 134,
    tempHp: 0,
    ki: { current: 17, maximum: 17 },
    practiced: { current: 4, maximum: 4 },
    speed: 50,
    reactionAvailable: true,
  };
  assert.doesNotMatch(renderSaraHud(model, { section: "status", showZeroHpBanner: true }), /sara-hud__zero/);
  const resources = renderSaraHud(model, { section: "resources", showZeroHpBanner: true });
  assert.equal((resources.match(/sara-hud__zero/g) ?? []).length, 1);

  setupBattle();
  executeBattleCommand("begin-own-turn");
  const state = structuredClone(getState());
  state.combat.hp.current = 0;
  const owner = getSessionContext();
  const markup = markupFor(state, owner);
  assert.equal((markup.match(/sara-hud__zero/g) ?? []).length, 1);
});
