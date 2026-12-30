import test from "node:test";
import assert from "node:assert/strict";
import { mountDecisions } from "../../scripts/ui/decision-ui.js";
import { createFakeDocument } from "../helpers/fake-dom.mjs";

const item = (overrides = {}) => ({
  kind: "conflict",
  characterId: "c1",
  clientKey: "hero",
  pendingCount: 2,
  needsConfirm: true,
  autoChoice: null,
  fields: [{ path: "/combat/hp/current", local: 5, server: 9 }],
  moreFields: 0,
  ...overrides
});

function setup({ decisions = [item()], resolve, onResolved } = {}) {
  const doc = createFakeDocument();
  let list = decisions;
  const calls = { resolved: [], onResolved: [], closed: 0, errors: [] };
  const mounted = mountDecisions({
    doc,
    getDecisions: async () => list,
    resolve:
      resolve ??
      (async (characterId, choice) => {
        calls.resolved.push([characterId, choice]);
        list = list.filter((entry) => entry.characterId !== characterId);
      }),
    nameOf: (key) => `Имя ${key}`,
    onResolved:
      onResolved ??
      (async (entry, choice) => {
        calls.onResolved.push([entry.characterId, choice]);
      }),
    onClosed: () => {
      calls.closed += 1;
    },
    onError: (error) => calls.errors.push(error)
  });
  const click = (selector) => doc.querySelector(selector).fire("click");
  const texts = (selector) => doc.body.all(selector).map((node) => node.textContent);
  const fieldLines = () =>
    (doc.querySelector("[data-decision-fields]")?.children ?? []).map((node) => node.textContent);
  return { doc, calls, mounted, click, texts, fieldLines, setList: (next) => (list = next) };
}

test("W3a: the dialog lists the character, the fields and the unsent changes in plain Russian", async () => {
  const context = setup();
  await context.mounted.open();
  assert.equal(context.mounted.isOpen(), true);
  const dialog = context.doc.querySelector("[data-decision-dialog]");
  assert.equal(dialog.getAttribute("role"), "dialog");
  assert.equal(dialog.getAttribute("aria-modal"), "true");
  assert.match(context.texts("[data-decision-intro]")[0], /«Имя hero» изменён на двух устройствах/);
  assert.deepEqual(context.fieldLines(), ["Здоровье (текущее): у вас 5, на сервере 9"]);
  assert.deepEqual(context.texts("[data-decision-pending]"), ["Неотправленных изменений: 2."]);
  assert.equal(context.doc.querySelector("[data-decision-mine]").textContent, "Оставить моё");
  assert.equal(context.doc.querySelector("[data-decision-theirs]").textContent, "Взять с сервера");
  assert.equal(context.texts("[data-decision-hint]").length, 2);
});

test("W3a: counted extra fields and a missing pending line are handled", async () => {
  const context = setup({ decisions: [item({ pendingCount: 0, moreFields: 3 })] });
  await context.mounted.open();
  assert.deepEqual(context.texts("[data-decision-pending]"), []);
  assert.equal(context.fieldLines().at(-1), "И ещё отличий: 3.");
});

test("W3a: a card without fields shows no field list", async () => {
  const context = setup({ decisions: [item({ kind: "duplicate", fields: [], pendingCount: 0 })] });
  await context.mounted.open();
  assert.equal(context.doc.querySelector("[data-decision-fields]"), null);
  assert.match(context.texts("[data-decision-intro]")[0], /уже есть на сервере/);
});

test("W3a: keeping mine resolves at once, reports done and refreshes the caller", async () => {
  const context = setup();
  await context.mounted.open();
  await context.click("[data-decision-mine]");
  assert.deepEqual(context.calls.resolved, [["c1", "mine"]]);
  assert.deepEqual(context.calls.onResolved, [["c1", "mine"]]);
  assert.equal(context.texts("[data-decision-done]")[0], "Готово. Больше решений не требуется.");
  assert.equal(context.doc.querySelector("[data-decision]"), null);
});

test("W3a: taking the server with unsent changes needs a second tap and names the loss", async () => {
  const context = setup();
  await context.mounted.open();
  await context.click("[data-decision-theirs]");
  assert.deepEqual(context.calls.resolved, []);
  assert.match(context.texts("[data-decision-warning]")[0], /Неотправленные изменения \(2\) будут потеряны/);
  assert.equal(context.doc.querySelector("[data-decision-mine]"), null);
  await context.click("[data-decision-confirm]");
  assert.deepEqual(context.calls.resolved, [["c1", "theirs"]]);
});

test("W3a: cancelling the confirmation returns to the two choices", async () => {
  const context = setup();
  await context.mounted.open();
  await context.click("[data-decision-theirs]");
  await context.click("[data-decision-cancel]");
  assert.equal(context.doc.querySelector("[data-decision-warning]"), null);
  assert.ok(context.doc.querySelector("[data-decision-mine]"));
  assert.deepEqual(context.calls.resolved, []);
});

test("W3a: taking the server without anything to lose needs no confirmation", async () => {
  const context = setup({ decisions: [item({ pendingCount: 0, needsConfirm: false })] });
  await context.mounted.open();
  await context.click("[data-decision-theirs]");
  assert.deepEqual(context.calls.resolved, [["c1", "theirs"]]);
});

test("W3a: a duplicate warns that the local sheet will be replaced", async () => {
  const context = setup({ decisions: [item({ kind: "duplicate", pendingCount: 0 })] });
  await context.mounted.open();
  await context.click("[data-decision-theirs]");
  assert.match(context.texts("[data-decision-warning]")[0], /заменён серверным/);
});

test("W3a: with several decisions the rest stay after one is made", async () => {
  const context = setup({ decisions: [item(), item({ characterId: "c2", clientKey: "other" })] });
  await context.mounted.open();
  assert.equal(context.doc.body.all("[data-decision]").length, 2);
  await context.click("[data-decision-mine]");
  assert.equal(context.doc.body.all("[data-decision]").length, 1);
  assert.equal(context.texts("[data-decision-done]")[0], "Готово.");
});

test("W3a: a failed resolution keeps the card, shows an error and can be repeated", async () => {
  let attempts = 0;
  const context = setup({
    resolve: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error("boom");
    }
  });
  await context.mounted.open();
  await context.click("[data-decision-mine]");
  assert.match(context.texts("[data-decision-error]")[0], /Ничего не изменилось/);
  assert.equal(context.calls.errors.length, 1);
  assert.ok(context.doc.querySelector("[data-decision]"));
  await context.click("[data-decision-mine]");
  assert.equal(context.doc.querySelector("[data-decision-error]"), null);
  assert.equal(attempts, 2);
});

test("W3a: a patch that is too large gets its own message", async () => {
  const context = setup({
    resolve: async () => {
      throw new RangeError("patch is too large to send");
    }
  });
  await context.mounted.open();
  await context.click("[data-decision-mine]");
  assert.match(context.texts("[data-decision-error]")[0], /слишком много/);
});

test("W3a: an error in the follow-up step does not undo or hide the resolution", async () => {
  const context = setup({
    onResolved: async () => {
      throw new Error("sync failed");
    }
  });
  await context.mounted.open();
  await context.click("[data-decision-mine]");
  assert.equal(context.doc.querySelector("[data-decision-error]"), null);
  assert.equal(context.texts("[data-decision-done]").length, 1);
  assert.equal(context.calls.errors.length, 1);
});

test("W3a: the buttons are disabled while a decision is being applied", async () => {
  let release;
  const context = setup({
    resolve: () =>
      new Promise((resolve) => {
        release = resolve;
      })
  });
  await context.mounted.open();
  const pending = context.click("[data-decision-mine]");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(context.doc.querySelector("[data-decision-mine]").disabled, true);
  assert.equal(context.doc.querySelector("[data-decision-theirs]").disabled, true);
  assert.equal(context.doc.querySelector("[data-decision-close]").disabled, false);
  release();
  await pending;
  assert.notEqual(context.doc.querySelector("[data-decision-mine]").disabled, true);
});

test("W3a: opening with nothing to decide says so, and open is idempotent", async () => {
  const context = setup({ decisions: [] });
  await context.mounted.open();
  await context.mounted.open();
  assert.equal(context.doc.body.all("[data-decision-dialog]").length, 1);
  assert.equal(context.texts("[data-decision-done]")[0], "Готово. Больше решений не требуется.");
});

test("W3a: close, backdrop and Escape remove the dialog and report it", async () => {
  const context = setup();
  await context.mounted.open();
  await context.click("[data-decision-close]");
  assert.equal(context.mounted.isOpen(), false);
  assert.equal(context.doc.querySelector("[data-decision-dialog]"), null);
  await context.mounted.open();
  await context.click("[data-decision-backdrop]");
  assert.equal(context.mounted.isOpen(), false);
  await context.mounted.open();
  let prevented = false;
  await context.doc
    .querySelector("[data-decision-dialog]")
    .fire("keydown", { key: "Escape", preventDefault: () => (prevented = true) });
  assert.equal(prevented, true);
  assert.equal(context.mounted.isOpen(), false);
  assert.equal(context.calls.closed, 3);
});

test("W3a: reopening starts without an old confirmation", async () => {
  const context = setup();
  await context.mounted.open();
  await context.click("[data-decision-theirs]");
  context.mounted.close();
  await context.mounted.open();
  assert.equal(context.doc.querySelector("[data-decision-warning]"), null);
});

test("W3a: the first action button receives focus", async () => {
  const context = setup();
  await context.mounted.open();
  assert.equal(context.doc.focused, context.doc.querySelector("[data-decision-mine]"));
});
