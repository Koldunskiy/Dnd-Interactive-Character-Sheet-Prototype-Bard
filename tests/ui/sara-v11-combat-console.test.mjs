import test from "node:test";
import assert from "node:assert/strict";
import {
  openCharacterSession, getSessionContext, getState, updateSessionState,
} from "../../scripts/state.js";
import { startBattle, beginOwnTurn } from "../../scripts/battle/transitions.js";
import { renderBattleConsole } from "../../scripts/render/render-battle-console.js";

function installGlobals() {
  globalThis.window = { confirm: () => true, scrollY: 0, scrollTo() {}, addEventListener() {}, localStorage: new Map() };
  globalThis.CustomEvent = class CustomEvent { constructor(type, options = {}) { this.type = type; this.detail = options.detail; } };
  globalThis.HTMLDialogElement = class HTMLDialogElement {
    constructor() { this.hidden = false; this.open = false; }
    showModal() { this.open = true; }
    close() { this.open = false; }
  };
  globalThis.document = {
    dispatchEvent() {}, querySelector() { return null; }, querySelectorAll() { return []; },
    getElementById() { return null; }, body: { style: {} },
  };
}

function consoleMarkup(prepare = () => {}) {
  installGlobals();
  openCharacterSession("sara-velaris", () => ({ status: "missing" }));
  updateSessionState(getSessionContext(), (draft) => { prepare(draft); return draft; });
  const owner = getSessionContext();
  return renderBattleConsole(structuredClone(getState()), {
    panel: "home",
    ownerKey: JSON.stringify([owner.characterId, owner.sessionGeneration]),
  });
}

function begin(draft) {
  const started = startBattle(draft, { rawD20: "10" }, { id: "p3a-battle" });
  if (!started.ok) throw new Error(started.reason);
}
function ownTurn(draft) {
  begin(draft);
  const turn = beginOwnTurn(draft, { id: "p3a-turn" });
  if (!turn.ok) throw new Error(turn.reason);
}

test("P3a own turn drops the events block but keeps incoming and roll access", () => {
  const markup = consoleMarkup(ownTurn);
  assert.doesNotMatch(markup, /<h2>События<\/h2>/);
  assert.doesNotMatch(markup, /data-battle-command-open="opportunity-unarmed"/);
  assert.match(markup, /data-battle-menu="incoming"/);
  assert.match(markup, /Проверка или спасбросок/);
  assert.match(markup, /data-battle-roll-shortcut="all" data-battle-roll-entry="quick"/);
  assert.doesNotMatch(markup, /data-battle-scene-action="initiative-info"/);
  assert.match(markup, /correct-initiative/);
  assert.doesNotMatch(markup, /Терпеливая оборона/);
  assert.doesNotMatch(markup, /undefined/);
});

test("P3a waiting phase keeps the three event cards", () => {
  const markup = consoleMarkup(begin);
  assert.match(markup, /По мне атакуют/);
  assert.match(markup, /data-battle-roll-shortcut="all"/);
  assert.match(markup, /data-battle-command-open="opportunity-unarmed"/);
});

test("P3a spent action moves action commands into the unavailable details", () => {
  const markup = consoleMarkup((draft) => { ownTurn(draft); draft.ui.turn.actionUsed = true; });
  const [main] = markup.split('<details class="battle-unavailable">');
  assert.doesNotMatch(main, /data-battle-command-open="racial-spell:poison-spray-2014"/);
  assert.match(markup, /<details class="battle-unavailable"><summary>Недоступные \(\d+\)<\/summary>/);
  assert.match(markup,
    /<details class="battle-unavailable">[\s\S]*data-battle-command-open="racial-spell:poison-spray-2014"/);
});

test("P3a outside console has one abilities section", () => {
  const markup = consoleMarkup(() => {});
  assert.match(markup, /Способности/);
  assert.doesNotMatch(markup, /Расовые заклинания/);
  assert.equal((markup.match(/data-battle-roll-shortcut="ability-check"/g) ?? []).length, 24);
  assert.doesNotMatch(markup, /undefined/);
});
