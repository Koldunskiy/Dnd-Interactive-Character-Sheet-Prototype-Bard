import test from "node:test";
import assert from "node:assert/strict";
import { mountSyncUpdates } from "../../scripts/ui/sync-updates.js";
import { createFakeDocument } from "../helpers/fake-dom.mjs";

const conflict = (overrides = {}) => ({
  kind: "conflict",
  characterId: "c1",
  clientKey: "hero",
  pendingCount: 1,
  needsConfirm: true,
  autoChoice: null,
  fields: [],
  moreFields: 0,
  ...overrides
});

function setup({ available = false, open = true, decisions = [] } = {}) {
  const doc = createFakeDocument();
  const calls = { apply: 0, notices: 0, resolved: [], settled: 0, opened: 0, errors: [] };
  let listener = null;
  let remote = available;
  let list = decisions;
  const mounted = mountSyncUpdates({
    doc,
    engine: {
      getDecisions: async () => list,
      resolve: async (characterId, choice) => {
        calls.resolved.push([characterId, choice]);
        list = list.filter((item) => item.characterId !== characterId);
      }
    },
    isSheetOpen: () => open,
    checkRemote: async () => remote,
    applyRemote: async () => {
      calls.apply += 1;
      remote = false;
      return { status: "applied" };
    },
    subscribeToState: (next) => {
      listener = next;
      return () => {
        listener = null;
      };
    },
    nameOf: (key) => `Имя ${key}`,
    onNoticesChanged: () => {
      calls.notices += 1;
    },
    onOpenDecisions: () => {
      calls.opened += 1;
    },
    onSettled: () => {
      calls.settled += 1;
    },
    onError: (error) => calls.errors.push(error)
  });
  return {
    doc,
    calls,
    mounted,
    emit: (metadata) => listener?.({}, metadata),
    banner: () => doc.querySelector("[data-sync-update]"),
    toast: () => doc.querySelector("[data-sync-decision]"),
    setRemote: (value) => {
      remote = value;
    },
    hasListener: () => listener !== null
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

test("W1b: the banner is hidden when there is nothing to apply", async () => {
  const context = setup();
  await context.mounted.refresh();
  assert.equal(context.banner().hidden, true);
  assert.equal(context.banner().style.display, "none");
});

test("W1b: the banner shows for an open sheet with a remote update", async () => {
  const context = setup({ available: true });
  await context.mounted.refresh();
  assert.equal(context.banner().hidden, false);
  assert.equal(context.banner().style.display, "flex");
  assert.match(context.banner().children[0].textContent, /обновления с другого устройства/);
  assert.equal(context.banner().getAttribute("role"), "status");
  assert.equal(context.banner().parentNode, context.doc.body);
});

test("W1b: the banner stays hidden when no sheet is open", async () => {
  const context = setup({ available: true, open: false });
  await context.mounted.refresh();
  assert.equal(context.banner().hidden, true);
});

test("W1b: the update button applies the remote data and hides the banner", async () => {
  const context = setup({ available: true });
  await context.mounted.refresh();
  await context.doc.querySelector("[data-sync-update-apply]").fire("click");
  await flush();
  assert.equal(context.calls.apply, 1);
  assert.equal(context.banner().hidden, true);
});

test("W1b: opening a session applies pending updates automatically", async () => {
  const context = setup({ available: true });
  await context.mounted.refresh();
  context.emit({ kind: "session-open" });
  await flush();
  assert.equal(context.calls.apply, 1);
  assert.equal(context.banner().hidden, true);
});

test("W1b: other state events do not apply anything", async () => {
  const context = setup({ available: true });
  context.emit({ kind: "change" });
  context.emit(null);
  await flush();
  assert.equal(context.calls.apply, 0);
});

test("W1b: a remote-apply event refreshes the banner", async () => {
  const context = setup({ available: true });
  await context.mounted.refresh();
  context.setRemote(false);
  context.emit({ kind: "remote-apply" });
  await flush();
  assert.equal(context.banner().hidden, true);
});

test("W1b: unmount removes the banner and unsubscribes", async () => {
  const context = setup({ available: true });
  await context.mounted.refresh();
  context.mounted.unmount();
  assert.equal(context.banner(), null);
  assert.equal(context.hasListener(), false);
});

test("W1b: errors during an automatic apply go to onError", async () => {
  const doc = createFakeDocument();
  const errors = [];
  let listener = null;
  mountSyncUpdates({
    doc,
    engine: { getDecisions: async () => [], resolve: async () => {} },
    isSheetOpen: () => true,
    checkRemote: async () => false,
    applyRemote: async () => {
      throw new Error("boom");
    },
    subscribeToState: (next) => {
      listener = next;
      return () => {};
    },
    onError: (error) => errors.push(error.message)
  });
  listener({}, { kind: "session-open" });
  await flush();
  assert.deepEqual(errors, ["boom"]);
});

test("W3a: a pending decision shows the decision toast with the character name", async () => {
  const context = setup({ decisions: [conflict()] });
  await context.mounted.refresh();
  assert.equal(context.toast().hidden, false);
  assert.equal(context.toast().style.display, "flex");
  assert.equal(context.toast().children[0].textContent, "Нужно решение по персонажу «Имя hero».");
  assert.equal(context.mounted.decisionCount(), 1);
  assert.deepEqual(context.mounted.notices(), ["Нужно решение по персонажу «Имя hero»."]);
  assert.equal(context.calls.notices, 1);
});

test("W3a: several decisions are counted in one toast", async () => {
  const context = setup({ decisions: [conflict(), conflict({ characterId: "c2", clientKey: "other" })] });
  await context.mounted.refresh();
  assert.equal(context.toast().children[0].textContent, "Нужно решений: 2.");
});

test("W3a: the decision toast hides the update banner until the decision is made", async () => {
  const context = setup({ available: true, decisions: [conflict()] });
  await context.mounted.refresh();
  assert.equal(context.toast().hidden, false);
  assert.equal(context.banner().hidden, true);
});

test("W3a: the decision toast stays hidden when no sheet is open", async () => {
  const context = setup({ open: false, decisions: [conflict()] });
  await context.mounted.refresh();
  assert.equal(context.toast().hidden, true);
  assert.equal(context.mounted.decisionCount(), 1);
});

test("W3a: the toast button opens the decision dialog", async () => {
  const context = setup({ decisions: [conflict()] });
  await context.mounted.refresh();
  await context.doc.querySelector("[data-sync-decision-open]").fire("click");
  await flush();
  assert.equal(context.calls.opened, 1);
});

test("W3a: decisions that are already identical are settled without asking", async () => {
  const context = setup({
    available: true,
    decisions: [
      conflict({ autoChoice: "mine" }),
      conflict({ kind: "duplicate", characterId: "l1", clientKey: "other", autoChoice: "theirs" })
    ]
  });
  await context.mounted.refresh();
  assert.deepEqual(context.calls.resolved, [
    ["c1", "mine"],
    ["l1", "theirs"]
  ]);
  assert.equal(context.calls.apply, 1);
  assert.equal(context.calls.settled, 1);
  assert.equal(context.toast().hidden, true);
  assert.equal(context.mounted.decisionCount(), 0);
});

test("W3a: a failed automatic settlement is reported and the decision stays", async () => {
  const doc = createFakeDocument();
  const errors = [];
  const mounted = mountSyncUpdates({
    doc,
    engine: {
      getDecisions: async () => [conflict({ autoChoice: "mine" })],
      resolve: async () => {
        throw new Error("nope");
      }
    },
    isSheetOpen: () => true,
    checkRemote: async () => false,
    applyRemote: async () => ({ status: "none" }),
    subscribeToState: () => () => {},
    onError: (error) => errors.push(error.message)
  });
  await mounted.refresh();
  assert.deepEqual(errors, ["nope"]);
  assert.equal(mounted.decisionCount(), 1);
});

test("W3a: unmount removes both toasts", async () => {
  const context = setup({ decisions: [conflict()] });
  await context.mounted.refresh();
  context.mounted.unmount();
  assert.equal(context.toast(), null);
});
