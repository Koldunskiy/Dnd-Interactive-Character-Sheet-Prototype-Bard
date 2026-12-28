import test from "node:test";
import assert from "node:assert/strict";
import {
  getState,
  getSessionContext,
  subscribe,
  updateSessionState,
} from "../../../scripts/state.js";
import { executeBattleCommand } from "../../../scripts/battle/battle-commands.js";
import {
  getWorkspaceSessionForTests,
  openIncomingAttack,
  openNormalAttack,
} from "../../../scripts/workspace/controller.js";
import { readIncomingEventReceipt } from "../../../scripts/actions/incoming-event.js";
import {
  fireWorkspaceAction,
  fireWorkspacePick,
  installWorkspaceFixture,
} from "../../helpers/workspace-fixture.mjs";

function typeIncoming(dialog, name, value) {
  if (["firstD20", "secondD20", "replyFirstD20", "replySecondD20", "replyDamage1", "replyDamage2", "deflectRoll", "attackRoll", "roll"].includes(name)) {
    if (value === "") {
      const controls = dialog.body.childNodes.filter((node) => node.name === name);
      for (const control of controls) control.checked = false;
      const field = {
        name,
        value: "",
        type: "radio",
        checked: false,
        dataset: { workspaceField: name },
        closest(selector) { return selector === "[data-workspace-field]" ? this : null; },
      };
      dialog.fire("change", { target: field });
      dialog.fire("input", { target: field });
      return controls[0] ?? null;
    }
    return fireWorkspacePick(dialog, name, value);
  }
  const control = dialog.body.querySelector?.(`[data-workspace-field][name="${name}"]`);
  if (control) {
    control.value = value;
    globalThis.document.activeElement = control;
    dialog.fire("input", { target: control });
    return control;
  }
  const field = {
    name,
    value,
    type: "number",
    dataset: { workspaceField: name },
    closest(selector) { return selector === "[data-workspace-field]" ? this : null; },
  };
  field.parentElement = dialog.body;
  dialog.fire("input", { target: field });
}

function assertStableReplyInput(dialog, name) {
  const field = dialog.body.querySelector(`[data-workspace-field][name="${name}"]`);
  assert.ok(field, `${name} control exists`);
  assert.equal(field.isConnected, true, `${name} remains connected`);
  assert.equal(globalThis.document.activeElement, field, `${name} remains active`);
  return field;
}

function startCaughtProjectile(dialog) {
  assert.equal(executeBattleCommand("start-battle", { rawD20: "12" }).status, "applied");
  assert.equal(executeBattleCommand("begin-own-turn").status, "applied");
  updateSessionState(getSessionContext(), (draft) => {
    if (!draft.monk.ordinaryTechniqueIds.includes("ll-monk:deflect-missile")) {
      draft.monk.ordinaryTechniqueIds.push("ll-monk:deflect-missile");
    }
    return draft;
  });
  assert.equal(openIncomingAttack().ok, true);
  fireWorkspaceAction(dialog, "incoming-source-projectile");
  fireWorkspaceAction(dialog, "incoming-hit");
  typeIncoming(dialog, "incomingDamage", "0");
  fireWorkspaceAction(dialog, "incoming-open-deflect");
  typeIncoming(dialog, "incomingDamage", "0");
  typeIncoming(dialog, "deflectRoll", "1");
  fireWorkspaceAction(dialog, "incoming-catch");
  fireWorkspaceAction(dialog, "incoming-apply-deflection");
  return {
    receiptId: getWorkspaceSessionForTests().incomingDraft.appliedReceipt.id,
    ki: getState().combat.ki.current,
    hp: getState().combat.hp.current,
  };
}

function startDeflectedMeleeSpell(dialog) {
  assert.equal(executeBattleCommand("start-battle", { rawD20: "12" }).status, "applied");
  assert.equal(executeBattleCommand("begin-own-turn").status, "applied");
  updateSessionState(getSessionContext(), (draft) => {
    if (!draft.monk.ordinaryTechniqueIds.includes("ll-monk:deflect-strike")) {
      draft.monk.ordinaryTechniqueIds.push("ll-monk:deflect-strike");
    }
    return draft;
  });
  assert.equal(openIncomingAttack().ok, true);
  fireWorkspaceAction(dialog, "incoming-source-melee-spell");
  fireWorkspaceAction(dialog, "incoming-hit");
  typeIncoming(dialog, "incomingDamage", "0");
  fireWorkspaceAction(dialog, "incoming-open-deflect");
  typeIncoming(dialog, "incomingDamage", "0");
  typeIncoming(dialog, "deflectRoll", "1");
  fireWorkspaceAction(dialog, "incoming-apply-deflection");
  return getWorkspaceSessionForTests().incomingDraft;
}

test("reply header back and cancel use reply actions after melee-spell deflection", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  try {
    const initial = startDeflectedMeleeSpell(dialog);
    assert.equal(initial.stage, "result");
    assert.ok(initial.appliedReceipt);
    assert.match(dialog.footer.innerHTML, /incoming-open-counter/);

    fireWorkspaceAction(dialog, "incoming-open-counter");
    assert.equal(getWorkspaceSessionForTests().incomingDraft.stage, "reply-input");
    assert.match(dialog.header.innerHTML, /data-workspace-action="incoming-reply-back"[^>]*>Назад/);
    assert.match(dialog.header.innerHTML, /data-workspace-action="incoming-reply-cancel"[^>]*>Отмена/);
    assert.doesNotMatch(dialog.header.innerHTML, /data-workspace-action="incoming-back"/);

    fireWorkspaceAction(dialog, "incoming-reply-back");
    assert.equal(getWorkspaceSessionForTests().incomingDraft.stage, "result");
    assert.ok(getWorkspaceSessionForTests().incomingDraft.appliedReceipt);

    fireWorkspaceAction(dialog, "incoming-open-counter");
    typeIncoming(dialog, "replyFirstD20", "20");
    typeIncoming(dialog, "replyTargetArmorClass", "15");
    fireWorkspaceAction(dialog, "incoming-reply-submit");
    assert.equal(getWorkspaceSessionForTests().incomingDraft.stage, "reply-damage");
    assert.match(dialog.header.innerHTML, /data-workspace-action="incoming-reply-back"[^>]*>Назад/);
    assert.match(dialog.header.innerHTML, /data-workspace-action="incoming-reply-cancel"[^>]*>Отмена/);

    fireWorkspaceAction(dialog, "incoming-reply-back");
    assert.equal(getWorkspaceSessionForTests().incomingDraft.stage, "reply-input");
  } finally {
    unsubscribe();
  }
});

test("production incoming handler completes a caught projectile return atomically", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  startCaughtProjectile(dialog);
  const kiBefore = getState().combat.ki.current;
  assert.equal(getWorkspaceSessionForTests().incomingDraft.stage, "result");
  assert.equal(getState().monk.techniqueRuntime.deflectContinuation.kind, "missile-return");

  fireWorkspaceAction(dialog, "incoming-open-return");
  typeIncoming(dialog, "replyFirstD20", "20");
  typeIncoming(dialog, "replyTargetArmorClass", "1");
  fireWorkspaceAction(dialog, "incoming-reply-submit");
  assert.equal(getWorkspaceSessionForTests().incomingDraft.stage, "reply-damage");
  assert.match(dialog.body.innerHTML, /name="replyDamage1"/);
  assert.match(dialog.body.innerHTML, /name="replyDamage2"/);
  typeIncoming(dialog, "replyDamage1", "5");
  typeIncoming(dialog, "replyDamage2", "4");
  const originalSetItem = window.localStorage.setItem;
  window.localStorage.setItem = () => { throw new Error("reply storage failure"); };
  try {
    fireWorkspaceAction(dialog, "incoming-reply-submit");
  } finally {
    window.localStorage.setItem = originalSetItem;
  }

  const draft = getWorkspaceSessionForTests().incomingDraft;
  assert.equal(draft.stage, "save-recovery");
  const replyOperationId = draft.operationIds.reply;
  const kiAfterCommit = getState().combat.ki.current;
  fireWorkspaceAction(dialog, "incoming-retry-save");
  const recoveredDraft = getWorkspaceSessionForTests().incomingDraft;
  assert.equal(recoveredDraft.stage, "reply-result",
    getWorkspaceSessionForTests().incomingDraft.error);
  assert.equal(getState().combat.ki.current, kiAfterCommit);
  assert.equal(getState().combat.ki.current, kiBefore - 1);
  assert.equal(getState().monk.techniqueRuntime.deflectContinuation.consumed, true);
  const sequence = getState().monk.combatAssistant.activeSequences.find((entry) =>
    entry.incomingReply?.operationId === replyOperationId);
  assert.equal(sequence.kind, "returned-projectile");
  assert.equal(sequence.status, "complete");
  assert.equal(sequence.resolvedAttacks[0].critical, true);
  assert.equal(sequence.resolvedAttacks[0].damageStatus, "recorded");
  assert.equal(sequence.resolvedAttacks[0].damageRolls.length, 2);
  unsubscribe();
});

test("reply-cancel footer preserves deflection; close declines safely without spending ki", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  const { receiptId, ki, hp } = startCaughtProjectile(dialog);
  const tokenId = getState().monk.techniqueRuntime.deflectContinuation.id;
  fireWorkspaceAction(dialog, "incoming-open-return");
  fireWorkspaceAction(dialog, "incoming-reply-cancel");
  assert.equal(getWorkspaceSessionForTests().incomingDraft.stage, "result");
  assert.equal(getState().combat.ki.current, ki);
  assert.equal(getState().monk.techniqueRuntime.deflectContinuation.id, tokenId);
  assert.equal(readIncomingEventReceipt(getState(), receiptId).outcome.effects.finalRemainder, 0);

  fireWorkspaceAction(dialog, "incoming-open-return");
  fireWorkspaceAction(dialog, "incoming-cancel");
  assert.equal(getWorkspaceSessionForTests().incomingDraft.stage, "result");
  assert.equal(getState().combat.ki.current, ki);
  fireWorkspaceAction(dialog, "incoming-close");
  assert.equal(getWorkspaceSessionForTests(), null);
  assert.equal(getState().monk.techniqueRuntime.deflectContinuation, undefined);
  assert.equal(getState().combat.ki.current, ki);
  assert.equal(getState().combat.hp.current, hp);
  fireWorkspaceAction(dialog, "incoming-close");
  assert.equal(getState().combat.ki.current, ki);
  unsubscribe();
});

test("missile miss consumes one ki and token without asking for damage", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  const { ki } = startCaughtProjectile(dialog);
  fireWorkspaceAction(dialog, "incoming-open-return");
  typeIncoming(dialog, "replyFirstD20", "1");
  typeIncoming(dialog, "replyTargetArmorClass", "15");
  fireWorkspaceAction(dialog, "incoming-reply-submit");
  const draft = getWorkspaceSessionForTests().incomingDraft;
  assert.equal(draft.stage, "reply-result");
  assert.equal(draft.appliedReceipt.outcome.hit, false);
  assert.equal(getState().combat.ki.current, ki - 1);
  assert.equal(getState().monk.techniqueRuntime.deflectContinuation.consumed, true);
  const sequence = getState().monk.combatAssistant.activeSequences.find((entry) =>
    entry.incomingReply?.operationId === draft.operationIds.reply);
  assert.equal(sequence.resolvedAttacks[0].damageStatus, "not-applicable");
  unsubscribe();
});

test("invalid attack preview in reply-damage shows its reason without damage controls", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  const { ki } = startCaughtProjectile(dialog);
  fireWorkspaceAction(dialog, "incoming-open-return");
  fireWorkspaceAction(dialog, "incoming-reply-hit");
  assert.equal(getWorkspaceSessionForTests().incomingDraft.stage, "reply-damage");
  assert.match(dialog.body.innerHTML, /role="status"/);
  assert.doesNotMatch(dialog.body.innerHTML, /name="replyDamage1"/);
  fireWorkspaceAction(dialog, "incoming-reply-submit");
  assert.equal(getWorkspaceSessionForTests().incomingDraft.stage, "reply-damage");
  assert.equal(getState().combat.ki.current, ki);
  assert.equal(getState().monk.techniqueRuntime.deflectContinuation.consumed, undefined);
  unsubscribe();
});

test("target label is informational; attack edits after damage clear rolls and rebuild stage", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  startCaughtProjectile(dialog);
  fireWorkspaceAction(dialog, "incoming-open-return");
  typeIncoming(dialog, "replyFirstD20", "20");
  typeIncoming(dialog, "replyTargetArmorClass", "1");
  fireWorkspaceAction(dialog, "incoming-reply-submit");
  typeIncoming(dialog, "replyDamage1", "5");
  typeIncoming(dialog, "replyDamage2", "4");
  typeIncoming(dialog, "replyTargetLabel", "Страж");
  let draft = getWorkspaceSessionForTests().incomingDraft;
  assert.equal(draft.stage, "reply-damage");
  assert.deepEqual(draft.replyDraft.damageRolls, ["5", "4"]);

  const firstD20 = typeIncoming(dialog, "replyFirstD20", "19");
  draft = getWorkspaceSessionForTests().incomingDraft;
  assert.equal(draft.stage, "reply-input");
  assert.equal(firstD20.checked, true);
  assert.equal(
    dialog.body.querySelector('[data-workspace-field][name="replyFirstD20"][value="19"]'),
    firstD20,
  );
  assert.equal(globalThis.document.activeElement, firstD20);
  assert.equal(firstD20.isConnected, true);
  assert.equal(draft.replyDraft.attack.firstD20, "19");
  assert.deepEqual(draft.replyDraft.damageRolls, []);
  assert.doesNotMatch(dialog.body.innerHTML, /name="replyDamage1"/);
  fireWorkspaceAction(dialog, "incoming-reply-submit");
  assert.equal(getWorkspaceSessionForTests().incomingDraft.stage, "reply-damage");
  assert.match(dialog.body.innerHTML, /name="replyDamage1"/);
  assert.doesNotMatch(dialog.body.innerHTML, /name="replyDamage2"/);
  unsubscribe();
});

test("reply numeric input preserves DOM identity and focus across typing, clearing, and damage invalidation", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  startCaughtProjectile(dialog);
  fireWorkspaceAction(dialog, "incoming-open-return");

  let firstD20 = typeIncoming(dialog, "replyFirstD20", "1");
  assert.equal(firstD20.checked, true);
  assert.equal(globalThis.document.activeElement, firstD20);
  firstD20 = typeIncoming(dialog, "replyFirstD20", "19");
  assert.equal(firstD20.checked, true);
  assert.equal(globalThis.document.activeElement, firstD20);
  assert.equal(firstD20.value, "19");
  assert.equal(getWorkspaceSessionForTests().incomingDraft.replyDraft.attack.firstD20, "19");

  assert.equal(dialog.body.querySelector('[name="replySecondD20"]'), null);
  assert.equal(dialog.body.querySelector('[name="replyRollMode"]').value, "normal");

  const armorClass = typeIncoming(dialog, "replyTargetArmorClass", "1");
  typeIncoming(dialog, "replyTargetArmorClass", "19");
  assert.equal(assertStableReplyInput(dialog, "replyTargetArmorClass"), armorClass);
  assert.equal(armorClass.value, "19");

  typeIncoming(dialog, "replyFirstD20", "");
  typeIncoming(dialog, "replyFirstD20", "18");
  firstD20 = dialog.body.querySelector('[data-workspace-field][name="replyFirstD20"][value="18"]');
  assert.equal(firstD20.checked, true);
  assert.equal(globalThis.document.activeElement, firstD20);
  assert.equal(firstD20.value, "18");

  fireWorkspaceAction(dialog, "incoming-reply-hit");
  typeIncoming(dialog, "replyDamage1", "5");
  typeIncoming(dialog, "replyFirstD20", "3");
  const selectedFirst = dialog.body.querySelector(
    '[data-workspace-field][name="replyFirstD20"][value="3"]',
  );
  assert.equal(selectedFirst.checked, true);
  assert.equal(getWorkspaceSessionForTests().incomingDraft.replyDraft.damageRolls.length, 0);
  assert.equal(dialog.body.querySelector('[data-workspace-field][name="replyDamage1"]'), null);
  assert.equal(getWorkspaceSessionForTests().incomingDraft.stage, "reply-input");
  unsubscribe();
});

test("duplicate operation without canonical evidence stays in verification", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  assert.equal(executeBattleCommand("start-battle", { rawD20: "12" }).status, "applied");
  assert.equal(openIncomingAttack().ok, true);
  fireWorkspaceAction(dialog, "incoming-miss");
  fireWorkspaceAction(dialog, "incoming-ebb-unarmed");
  const operationId = getWorkspaceSessionForTests().incomingDraft.operationIds.reply;
  assert.equal(updateSessionState(getSessionContext(), (draft) => draft, {
    operationId,
    metadata: { kind: "test-operation-collision" },
  }).status, "applied");
  typeIncoming(dialog, "replyFirstD20", "1");
  typeIncoming(dialog, "replyTargetArmorClass", "10");
  fireWorkspaceAction(dialog, "incoming-reply-submit");
  const draft = getWorkspaceSessionForTests().incomingDraft;
  assert.equal(draft.stage, "verification");
  assert.equal(draft.pendingOperationId, operationId);
  assert.equal(draft.appliedReceipt, null);
  fireWorkspaceAction(dialog, "incoming-reply-submit");
  assert.equal(getWorkspaceSessionForTests().incomingDraft.stage, "verification");
  assert.equal(getState().ui.turn.reactionUsed, false);
  unsubscribe();
});

test("receipt inspection exception after commit is contained and locks the reply", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  assert.equal(executeBattleCommand("start-battle", { rawD20: "12" }).status, "applied");
  assert.equal(openIncomingAttack().ok, true);
  fireWorkspaceAction(dialog, "incoming-miss");
  fireWorkspaceAction(dialog, "incoming-ebb-unarmed");
  typeIncoming(dialog, "replyFirstD20", "1");
  typeIncoming(dialog, "replyTargetArmorClass", "10");
  let assistant;
  let originalSequences;
  const throwDuringInspection = subscribe((state, metadata) => {
    if (metadata?.kind !== "sara-incoming-reply") return;
    assistant = state.monk.combatAssistant;
    originalSequences = assistant.activeSequences;
    Object.defineProperty(assistant, "activeSequences", {
      configurable: true,
      get() { throw new Error("receipt inspection failure"); },
    });
    throw new Error("post-commit subscriber failure");
  });
  assert.doesNotThrow(() => fireWorkspaceAction(dialog, "incoming-reply-submit"));
  throwDuringInspection();
  const draft = getWorkspaceSessionForTests().incomingDraft;
  assert.equal(draft.stage, "verification");
  assert.match(draft.error, /receipt inspection failure/);
  Object.defineProperty(assistant, "activeSequences", {
    configurable: true,
    enumerable: true,
    writable: true,
    value: originalSequences,
  });
  assert.equal(originalSequences.some((entry) =>
    entry.incomingReply?.operationId === draft.operationIds.reply), true);
  unsubscribe();
});

test("U1 end-battle during reply does not restore the suspended parent workspace", () => {
  const { dialog, unsubscribe } = installWorkspaceFixture({ embeddedHost: true });
  assert.equal(executeBattleCommand("start-battle", { rawD20: "12" }).status, "applied");
  assert.equal(executeBattleCommand("begin-own-turn").status, "applied");
  assert.equal(openNormalAttack().ok, true);
  const parentId = getWorkspaceSessionForTests().workspaceSessionId;
  assert.equal(openIncomingAttack().ok, true);
  fireWorkspaceAction(dialog, "incoming-miss");
  fireWorkspaceAction(dialog, "incoming-ebb-unarmed");
  const owner = getSessionContext();
  const battleId = getState().battleConsole.current.id;
  fireWorkspaceAction(dialog, "end-battle", {
    battleId,
    battleOwner: JSON.stringify([owner.characterId, owner.sessionGeneration]),
  });
  assert.equal(getState().battleConsole.current, null);
  assert.equal(getWorkspaceSessionForTests(), null);
  assert.notEqual(getWorkspaceSessionForTests()?.workspaceSessionId, parentId);
  unsubscribe();
});
