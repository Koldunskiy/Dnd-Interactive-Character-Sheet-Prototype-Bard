import test from "node:test";
import assert from "node:assert/strict";
import { sara } from "../../data/sara.js";
import { executeBattleCommand } from "../../scripts/battle/battle-commands.js";
import { openCharacterSession, getSessionContext, getState } from "../../scripts/state.js";
import { renderBattleConsole } from "../../scripts/render/render-battle-console.js";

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
    constructor() { this.hidden = false; this.dataset = {}; this.style = {}; }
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

test("S2 own turn uses action and bonus command rows", () => {
  const owner = setupBattle();
  executeBattleCommand("begin-own-turn");
  const markup = markupFor(getState(), owner);
  assert.match(markup, /<h2>Действие <span class="s">доступно<\/span><\/h2>/);
  assert.match(markup, /<strong>Атаковать<\/strong>/);
  assert.match(markup, /battle-command-row/);
  assert.match(markup, /<h2>Бонусное <span class="s">доступно<\/span><\/h2>/);
  assert.match(markup, /<h2>События<\/h2>/);
  assert.match(markup, /По мне атакуют/);
  assert.match(markup, /<strong>Бросок<\/strong>/);
  assert.match(markup, /Провоцированная атака/);
  assert.doesNotMatch(markup, /data-battle-menu="(?:action|bonus)"/);
});

test("S2 waiting and outside screens use Sara headers", () => {
  const owner = setupBattle();
  const waiting = markupFor(getState(), owner);
  assert.match(waiting, /<h2>Пока не мой ход <span class="s">реакция готова<\/span><\/h2>/);
  const outside = structuredClone(sara);
  outside.battleConsole = { ...(outside.battleConsole ?? {}), current: null };
  outside.monk = { ...(outside.monk ?? {}), functionalRuntime: { rest: null } };
  const exploration = markupFor(outside, owner);
  assert.match(exploration, /<h2>Вне боя<\/h2>/);
  for (const title of ["Восприятие", "Умения", "Расовые заклинания"]) {
    assert.match(exploration, new RegExp(title));
  }
  assert.doesNotMatch(exploration, /outside-rest|completed-rest|saved-records/);
  assert.doesNotMatch(exploration, /<strong>Вещи<\/strong>/);
  assert.doesNotMatch(exploration, /<strong>Техники<\/strong>/);
});

test("S2 quick actions, end button and combat markup use Sara classes", () => {
  const owner = setupBattle();
  executeBattleCommand("begin-own-turn");
  const markup = markupFor(getState(), owner);
  assert.match(markup, /class="qbtn dmg sara-quick-actions__damage"/);
  assert.match(markup, /class="qbtn heal sara-quick-actions__heal"/);
  assert.match(markup, /class="endb"[^>]*data-sara-end-battle/);
  assert.match(markup, /<details class="battle-scene-menu">\s*<summary aria-label="Меню сцены"><\/summary>\s*<div class="battle-scene-menu__panel">/);
  assert.doesNotMatch(markup, /data-battle-scene-action="tools"/);
  assert.doesNotMatch(markup, /class="btn\b/);
});

test("Sara scene menu hides empty tools and keeps outside/combat items gated", () => {
  setupBattle();
  executeBattleCommand("begin-own-turn");
  const outside = structuredClone(sara);
  outside.battleConsole = { ...(outside.battleConsole ?? {}), current: null };
  outside.monk = { ...(outside.monk ?? {}), functionalRuntime: { rest: null } };
  const outsideMarkup = renderBattleConsole(outside, {
    panel: "home",
    ownerKey: '["sara-velaris",1]',
  });
  assert.doesNotMatch(outsideMarkup, /class="battle-scene-menu"/);

  outside.monk.functionalRuntime.rest = { kind: "short", phase: "hit-dice", id: "rest-1" };
  const restMarkup = renderBattleConsole(outside, {
    panel: "home",
    ownerKey: '["sara-velaris",1]',
  });
  assert.match(restMarkup, /class="battle-scene-menu"/);
  assert.match(restMarkup, /data-battle-scene-action="tools"/);

  const combat = structuredClone(getState());
  const combatMarkup = renderBattleConsole(combat, {
    panel: "home",
    ownerKey: '["sara-velaris",1]',
  });
  assert.match(combatMarkup, /correct-initiative/);
  assert.match(combatMarkup, /initiative-info/);
  assert.doesNotMatch(combatMarkup, /data-battle-scene-action="tools"/);

  const aurelia = structuredClone(sara);
  aurelia.profile.id = "aurelia";
  aurelia.profile.name = "Аурелия";
  aurelia.battleConsole = { ...(aurelia.battleConsole ?? {}), current: null };
  const aureliaMarkup = renderBattleConsole(aurelia, {
    panel: "home",
    ownerKey: '["aurelia",1]',
  });
  assert.doesNotMatch(aureliaMarkup, /outside-rest/);
  assert.match(aureliaMarkup, /data-battle-scene-action="tools"/);
});

test("outside abilities use command rows and hide duplicated techniques", () => {
  const owner = setupBattle();
  const outside = structuredClone(sara);
  outside.battleConsole = { ...(outside.battleConsole ?? {}), current: null };
  const markup = renderBattleConsole(outside, {
    panel: "home",
    ownerKey: JSON.stringify([owner.characterId, owner.sessionGeneration]),
  });
  assert.match(markup, /battle-command-row/);
  assert.doesNotMatch(markup, /Открыть панель/);
  assert.doesNotMatch(markup, /data-battle-navigate="techniques"/);
});

test("S2 zero HP healing action is gold", () => {
  setupBattle();
  executeBattleCommand("begin-own-turn");
  const state = structuredClone(getState());
  state.combat.hp.current = 0;
  const markup = markupFor(state, getSessionContext());
  assert.match(markup, /class="qbtn heal gold sara-quick-actions__heal"/);
});
