import test from "node:test";
import assert from "node:assert/strict";
import { mountSyncUpdates } from "../../scripts/ui/sync-updates.js";
import { createFakeDocument } from "../helpers/fake-dom.mjs";

function setup({ available = false, open = true, syncState = {} } = {}) {
  const doc = createFakeDocument();
  const calls = { apply: 0, notices: 0, errors: [] };
  let listener = null;
  let remote = available;
  const mounted = mountSyncUpdates({
    doc,
    engine: { getState: async () => syncState },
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
    onError: (error) => calls.errors.push(error)
  });
  return {
    doc,
    calls,
    mounted,
    emit: (metadata) => listener?.({}, metadata),
    banner: () => doc.querySelector("[data-sync-update]"),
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

test("W1b: notices come from the sync state with character names", async () => {
  const context = setup({
    syncState: {
      duplicates: [{ characterId: "l1", clientKey: "hero" }],
      diverged: [{ characterId: "s2", clientKey: "other" }]
    }
  });
  await context.mounted.refresh();
  const notices = context.mounted.notices();
  assert.equal(notices.length, 2);
  assert.match(notices[0], /«Имя hero» уже есть на сервере/);
  assert.match(notices[1], /«Имя other»/);
  assert.equal(context.calls.notices, 1);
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
    engine: { getState: async () => ({}) },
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
