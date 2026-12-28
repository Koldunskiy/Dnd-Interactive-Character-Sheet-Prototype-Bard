import test from "node:test";
import assert from "node:assert/strict";

import { getHeroOpenKeys, resetHeroOpenState } from "../../scripts/hero-sections.js";
import { bindHeroActions } from "../../scripts/hero-actions.js";

const KEY = "character-sheet:hero-pins:v1";

function setup(storageData = {}) {
  const listeners = [];
  const dispatched = [];
  const store = new Map(Object.entries(storageData));
  const previousDocument = globalThis.document;
  const storageDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const doc = {
    addEventListener: (type, handler, capture) => listeners.push({ type, handler, capture }),
    dispatchEvent: (event) => dispatched.push(event.type),
    querySelector: (selector) => (selector === ".page" ? { dataset: { characterId: "aurelia" } } : null),
  };
  globalThis.document = doc;
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    writable: true,
    value: { getItem: (key) => (store.has(key) ? store.get(key) : null), setItem: (key, value) => store.set(key, String(value)) },
  });
  const restore = () => {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (storageDescriptor) Object.defineProperty(globalThis, "localStorage", storageDescriptor);
    else delete globalThis.localStorage;
  };
  return { doc, listeners, dispatched, store, restore };
}

test("hero actions bind once and remember which section the user opened", async () => {
  resetHeroOpenState();
  const env = setup();
  try {
    const { bindHeroActions: freshBind } = await import("../../scripts/hero-actions.js?once=1");
    freshBind(env.doc);
    freshBind(env.doc);
    assert.equal(env.listeners.length, 2, "two document listeners and no duplicates");
    const toggle = env.listeners.find((item) => item.type === "toggle");
    assert.equal(toggle.capture, true);
    toggle.handler({ target: { tagName: "DETAILS", dataset: { heroSection: "path" }, open: true } });
    toggle.handler({ target: { tagName: "DETAILS", dataset: { heroSection: "pin" }, open: false } });
    toggle.handler({ target: { tagName: "DIV", dataset: { heroSection: "lore" }, open: true } });
    toggle.handler({ target: { tagName: "DETAILS", dataset: {}, open: true } });
    assert.deepEqual([...getHeroOpenKeys("aurelia")], ["path"]);
  } finally {
    env.restore();
  }
});

test("a pin click stores the choice from the defaults and announces the change", async () => {
  resetHeroOpenState();
  const env = setup();
  try {
    const { bindHeroActions: freshBind } = await import("../../scripts/hero-actions.js?once=2");
    freshBind(env.doc);
    const click = env.listeners.find((item) => item.type === "click");
    const picker = { dataset: { heroDefaultPins: "fa,fb,fc" } };
    const button = { dataset: { heroPin: "fa" }, closest: (selector) => (selector === "[data-hero-default-pins]" ? picker : null) };
    click.handler({ target: { closest: (selector) => (selector === "[data-hero-pin]" ? button : null) } });
    assert.deepEqual(JSON.parse(env.store.get(KEY)), { aurelia: ["fb", "fc"] });
    assert.deepEqual(env.dispatched, ["sara:hero-pins-changed"]);
    click.handler({ target: { closest: () => null } });
    assert.equal(env.dispatched.length, 1, "clicks elsewhere are ignored");
  } finally {
    env.restore();
  }
});

test("hero actions do nothing without a document", () => {
  assert.doesNotThrow(() => bindHeroActions(null));
});
