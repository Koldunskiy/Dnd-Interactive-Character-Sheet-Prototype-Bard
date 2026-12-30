import test from "node:test";
import assert from "node:assert/strict";
import { WAKE_MIN_GAP_MS, bindWakeEvents } from "../../scripts/sync/wake.js";

globalThis.fetch = async () => {
  throw new Error("unexpected network access");
};

function setup(overrides = {}) {
  const doc = new EventTarget();
  doc.visibilityState = "visible";
  const win = new EventTarget();
  const wakes = [];
  let time = 1000;
  const unbind = bindWakeEvents({
    doc,
    win,
    onWake: (reason) => wakes.push(reason),
    now: () => time,
    ...overrides
  });
  return {
    doc,
    win,
    wakes,
    unbind,
    advance: (ms) => {
      time += ms;
    }
  };
}

const show = (doc) => doc.dispatchEvent(new Event("visibilitychange"));
const online = (win) => win.dispatchEvent(new Event("online"));

test("the minimum gap between visible wakes is 15 seconds", () => {
  assert.equal(WAKE_MIN_GAP_MS, 15000);
});

test("only a visible tab wakes the sync", () => {
  const { doc, wakes } = setup();
  doc.visibilityState = "hidden";
  show(doc);
  assert.deepEqual(wakes, []);
  doc.visibilityState = "visible";
  show(doc);
  assert.deepEqual(wakes, ["visible"]);
});

test("a second visible wake inside the gap is ignored and one after the gap is accepted", () => {
  const { doc, wakes, advance } = setup();
  show(doc);
  advance(WAKE_MIN_GAP_MS - 1);
  show(doc);
  assert.deepEqual(wakes, ["visible"]);
  advance(1);
  show(doc);
  assert.deepEqual(wakes, ["visible", "visible"]);
});

test("the online event always wakes the sync", () => {
  const { win, wakes } = setup();
  online(win);
  online(win);
  assert.deepEqual(wakes, ["online", "online"]);
});

test("unbinding removes both handlers", () => {
  const { doc, win, wakes, unbind } = setup();
  unbind();
  show(doc);
  online(win);
  assert.deepEqual(wakes, []);
});

test("without a document and a window nothing is bound and nothing throws", () => {
  const unbind = bindWakeEvents({ doc: null, win: null, onWake() {} });
  assert.equal(typeof unbind, "function");
  unbind();
});

test("onWake is required", () => {
  assert.throws(() => bindWakeEvents({ doc: null, win: null }), TypeError);
});
