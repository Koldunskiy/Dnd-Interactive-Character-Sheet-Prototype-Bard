import test from "node:test";
import assert from "node:assert/strict";
import { listLocalSheets } from "../../scripts/sync/local-sheets.js";

globalThis.fetch = async () => {
  throw new Error("unexpected network access");
};

const descriptorOf = (id) => ({
  id,
  defaults: { profile: { id, name: id }, marker: "defaults" }
});

const forbidden = () => {
  throw new Error("the listing itself must not touch storage");
};
const storage = { getItem: forbidden, setItem: forbidden, removeItem: forbidden };

test("only saved characters are listed and everything else is skipped with a reason", async () => {
  const states = {
    aurelia: { status: "loaded", state: { profile: { id: "aurelia" }, saved: true } },
    "sara-velaris": { status: "missing" },
    "edvin-kholt": { status: "invalid", reason: "bad" },
    offline: { status: "unavailable", reason: "no storage" },
    mixed: { status: "loaded", state: { profile: { id: "mixed" } } }
  };
  const seen = [];
  const result = await listLocalSheets({
    storage,
    listChoices: () =>
      ["aurelia", "sara-velaris", "edvin-kholt", "offline", "mixed", "ghost", "broken"].map(
        (id) => ({ id })
      ),
    ensureLoaded: async (id) => {
      if (id === "ghost") return null;
      if (id === "broken") throw new Error("load failed");
      return descriptorOf(id);
    },
    loadState: (descriptor, args) => {
      seen.push(args.storage);
      return states[descriptor.id];
    },
    merge: (base, saved) => {
      if (saved.profile.id === "mixed") throw new Error("merge failed");
      return { ...base, ...saved };
    }
  });
  assert.deepEqual(
    result.sheets.map((sheet) => sheet.id),
    ["aurelia"]
  );
  assert.equal(result.sheets[0].state.marker, "defaults");
  assert.equal(result.sheets[0].state.saved, true);
  assert.deepEqual(result.skipped, [
    { id: "sara-velaris", reason: "missing" },
    { id: "edvin-kholt", reason: "invalid" },
    { id: "offline", reason: "unavailable" },
    { id: "mixed", reason: "merge-failed" },
    { id: "ghost", reason: "unknown" },
    { id: "broken", reason: "load-failed" }
  ]);
  assert.ok(seen.length > 0 && seen.every((value) => value === storage));
  assert.equal(Boolean(result.unavailable), false);
});

test("without localStorage nothing is loaded", async () => {
  const calls = { choices: 0, ensure: 0 };
  const result = await listLocalSheets({
    listChoices: () => {
      calls.choices += 1;
      return [];
    },
    ensureLoaded: async () => {
      calls.ensure += 1;
      return null;
    }
  });
  assert.deepEqual(result, { sheets: [], skipped: [], unavailable: true });
  assert.deepEqual(calls, { choices: 0, ensure: 0 });
});

test("a localStorage that throws on access is treated as unavailable", async () => {
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    get() {
      return {
        get localStorage() {
          throw new Error("denied");
        }
      };
    }
  });
  try {
    const result = await listLocalSheets({
      listChoices: () => {
        throw new Error("must not be called");
      }
    });
    assert.equal(result.unavailable, true);
    assert.deepEqual(result.sheets, []);
  } finally {
    delete globalThis.window;
  }
});
