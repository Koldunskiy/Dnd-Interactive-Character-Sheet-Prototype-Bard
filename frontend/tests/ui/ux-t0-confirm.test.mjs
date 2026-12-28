import test from "node:test";
import assert from "node:assert/strict";
import { sara } from "../../data/sara.js";
import { character as aurelia } from "../../data/character.js";
import { getWorkspaceSessionForTests } from "../../scripts/workspace/controller.js";

test("T0.1 confirmation grant has a try/finally scope", async () => {
  const confirm = await import("../../scripts/ui/confirm-sheet.js");
  confirm.setConfirmationMode("native");
  globalThis.window = {
    confirm: () => false,
  };

  const result = confirm.withConfirmationGrant(() => (
    confirm.requestConfirmation("разрешено внутри одного вызова")
  ));
  assert.equal(result, true);
  assert.equal(confirm.requestConfirmation("должно снова потребовать native-подтверждение"), false);

  assert.throws(() => confirm.withConfirmationGrant(() => {
    assert.equal(confirm.requestConfirmation("разрешено до исключения"), true);
    throw new Error("ошибка");
  }), /ошибка/);
  assert.equal(confirm.requestConfirmation("grant должен быть очищен"), false);
});

test("T0.2 PRECONFIRM resolves concentration spell by canonical id", async () => {
  const { PRECONFIRM } = await import("../../scripts/action-handlers.js");
  const draft = structuredClone(sara);
  draft.combat.concentration = "Гипнотический узор";

  const preconfirm = PRECONFIRM["spell-cast"](draft, {
    dataset: { spellId: "hypnotic-pattern-2014" },
  });

  assert.equal(preconfirm?.title, "Заменить концентрацию?");
  assert.match(preconfirm?.message ?? "", /Гипнотический узор/);
  assert.equal(preconfirm?.tone, "danger");
});

test("T0.3 PRECONFIRM spell-cast follows concentration state", async () => {
  const { PRECONFIRM } = await import("../../scripts/action-handlers.js");
  const draft = structuredClone(aurelia);
  draft.combat ??= {};
  draft.combat.concentration = "Гипнотический узор";
  const target = { dataset: { spellId: "hypnotic-pattern-2014" } };
  assert.ok(PRECONFIRM["spell-cast"](draft, target));

  draft.combat.concentration = "";
  assert.equal(PRECONFIRM["spell-cast"](draft, target), null);
});

test("T0.4 incoming-hit ignores source stage and accepts melee outcome", async () => {
  const fixture = await import("../helpers/workspace-fixture.mjs");
  const controller = await import("../../scripts/workspace/controller.js");
  const stateModule = await import("../../scripts/state.js");
  const battle = await import("../../scripts/battle/battle-commands.js");
  const { dialog, unsubscribe } = fixture.installWorkspaceFixture({ embeddedHost: true });
  try {
    assert.equal(battle.executeBattleCommand("start-battle", { rawD20: "12" }).status, "applied");
    assert.equal(controller.openIncomingAttack().ok, true);
    let draft = getWorkspaceSessionForTests().incomingDraft;
    assert.equal(draft.stage, "source");
    fixture.fireWorkspaceAction(dialog, "incoming-hit");
    draft = getWorkspaceSessionForTests().incomingDraft;
    assert.equal(draft.stage, "source");

    fixture.fireWorkspaceAction(dialog, "incoming-source-melee");
    fixture.fireWorkspaceAction(dialog, "incoming-hit");
    draft = getWorkspaceSessionForTests().incomingDraft;
    assert.equal(draft.stage, "damage");
    assert.equal(draft.source, "melee");
  } finally {
    unsubscribe();
  }
});

test("T0.5a requestEndBattle sheet confirms and cancels synchronously through onSettled", async () => {
  const confirm = await import("../../scripts/ui/confirm-sheet.js");
  const controller = await import("../../scripts/workspace/controller.js");
  const stateModule = await import("../../scripts/state.js");
  const commands = await import("../../scripts/battle/battle-commands.js");

  installSheetDocument();
  confirm.setConfirmationMode("sheet");
  globalThis.window = {};
  stateModule.openCharacterSession("sara-velaris", () => ({ status: "missing" }));
  assert.equal(commands.executeBattleCommand("start-battle", { rawD20: "12" }).status, "applied");
  const owner = stateModule.getSessionContext();
  const battleId = stateModule.getState().battleConsole.current.id;
  let settled = null;
  const pending = controller.requestEndBattle({ owner, battleId }, {
    onSettled(result) { settled = result; },
  });
  assert.equal(pending.status, "pending-confirmation");
  assert.equal(settled, null);

  const sheet = globalThis.document.body.children.at(-1);
  sheet.confirmButton.listeners.click();
  assert.equal(settled?.status, "applied", settled?.reason ?? "sheet confirm did not settle applied");
  assert.equal(stateModule.getState().battleConsole.current, null);

  stateModule.openCharacterSession("sara-velaris", () => ({ status: "missing" }));
  assert.equal(commands.executeBattleCommand("start-battle", { rawD20: "12" }).status, "applied");
  const owner2 = stateModule.getSessionContext();
  const battleId2 = stateModule.getState().battleConsole.current.id;
  let cancelled = null;
  const pendingCancel = controller.requestEndBattle({ owner: owner2, battleId: battleId2 }, {
    onSettled(result) { cancelled = result; },
  });
  assert.equal(pendingCancel.status, "pending-confirmation");
  globalThis.document.body.children.at(-1).cancelButton.listeners.click();
  assert.equal(cancelled?.status, "cancelled");
  assert.equal(controller.requestEndBattle({
    owner: owner2,
    battleId: battleId2,
  }, { confirm: () => true }).status, "applied");
});

function installSheetDocument() {
  const sheetNodes = [];
  globalThis.document = {
    body: {
      children: sheetNodes,
      appendChild(child) { sheetNodes.push(child); return child; },
    },
    dispatchEvent() {},
    querySelector() { return null; },
    createElement(tagName) {
      const element = {
        tagName,
        children: [],
        dataset: {},
        className: "",
        classList: { add() {} },
        listeners: {},
        setAttribute() {},
        appendChild(child) { this.children.push(child); return child; },
        remove() {},
        addEventListener(name, handler) { this.listeners[name] = handler; },
        querySelector(selector) {
          if (selector === "[data-confirm-sheet-title]") return this.titleElement;
          if (selector === "[data-confirm-sheet-message]") return this.messageElement;
          if (selector === "[data-confirm-sheet-cancel]") return this.cancelButton;
          if (selector === "[data-confirm-sheet-confirm]") return this.confirmButton;
          if (selector === "[data-confirm-sheet-backdrop]") return this.backdrop;
          return null;
        },
        set innerHTML(value) {
          this.titleElement = makeTextNode();
          this.messageElement = makeTextNode();
          this.cancelButton = makeButton();
          this.confirmButton = makeButton();
          this.backdrop = makeTextNode();
        },
        get innerHTML() { return ""; },
        focus() {},
      };
      return element;
    },
  };

  function makeTextNode() {
    return {
      textContent: "",
      setAttribute() {},
      addEventListener() {},
      listeners: {},
    };
  }
  function makeButton() {
    return {
      textContent: "",
      dataset: {},
      className: "",
      classList: { add() {} },
      listeners: {},
      addEventListener(name, handler) { this.listeners[name] = handler; },
      focus() {},
    };
  }
}

test("T0.5b requestEndBattle native and DI stay synchronous", async () => {
  const controller = await import("../../scripts/workspace/controller.js");
  const stateModule = await import("../../scripts/state.js");
  const commands = await import("../../scripts/battle/battle-commands.js");
  const confirm = await import("../../scripts/ui/confirm-sheet.js");

  for (const mode of ["native", "di"]) {
    globalThis.document = { dispatchEvent() {}, querySelector() { return null; } };
    globalThis.window = { confirm: () => true };
    stateModule.openCharacterSession("sara-velaris", () => ({ status: "missing" }));
    assert.equal(commands.executeBattleCommand("start-battle", { rawD20: "12" }).status, "applied");
    const owner = stateModule.getSessionContext();
    const battleId = stateModule.getState().battleConsole.current.id;
    confirm.setConfirmationMode(mode === "native" ? "native" : "native");
    const result = mode === "di"
      ? controller.requestEndBattle({ owner, battleId }, { confirm: () => true })
      : controller.requestEndBattle({ owner, battleId });
    assert.notEqual(result.status, "pending-confirmation");
    assert.equal(result.status, "applied");
  }
});

test("T0.5c askConfirmation defaults are Russian", async () => {
  installSheetDocument();
  const confirm = await import("../../scripts/ui/confirm-sheet.js");
  confirm.setConfirmationMode("sheet");
  globalThis.window = {};
  confirm.askConfirmation({}, () => {});
  const sheet = globalThis.document.body.children.at(-1);
  assert.equal(sheet.titleElement.textContent, "Подтвердите действие");
  assert.equal(sheet.confirmButton.textContent, "Подтвердить");
  assert.equal(sheet.cancelButton.textContent, "Отмена");
});

test("T0.5d PRECONFIRM spell-cast concentration variants", async () => {
  const { PRECONFIRM } = await import("../../scripts/action-handlers.js");
  const draft = structuredClone(aurelia);
  draft.combat ??= {};
  draft.combat.concentration = "Чужое заклинание";
  const concentrationTarget = { dataset: { spellId: "hypnotic-pattern-2014" } };
  const concentration = PRECONFIRM["spell-cast"](draft, concentrationTarget);
  assert.equal(concentration?.confirmLabel, "Заменить");
  assert.match(concentration?.message ?? "", /Чужое заклинание/);

  draft.combat.concentration = "";
  assert.equal(PRECONFIRM["spell-cast"](draft, concentrationTarget), null);

  const nonConcentrationTarget = { dataset: { spellId: "fire-bolt" } };
  draft.combat.concentration = "Другое заклинание";
  assert.equal(PRECONFIRM["spell-cast"](draft, nonConcentrationTarget), null);
});

test("F.10 PRECONFIRM spell-cast names the new spell in Russian", async () => {
  const { PRECONFIRM } = await import("../../scripts/action-handlers.js");
  const draft = structuredClone(sara);
  draft.combat.concentration = "Чужое заклинание";
  const preconfirm = PRECONFIRM["spell-cast"](draft, { dataset: { spellId: "hypnotic-pattern-2014" } });
  assert.match(preconfirm?.message ?? "", /Гипнотический узор/);
  assert.doesNotMatch(preconfirm?.message ?? "", /Hypnotic Pattern/);
});
