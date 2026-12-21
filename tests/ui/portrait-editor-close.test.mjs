import test from "node:test";
import assert from "node:assert/strict";

const editorModule = await import("../../scripts/portrait-editor.js").catch(() => null);

function makeFakeDom() {
  const log = [];
  const listeners = new Map();
  const node = (name) => ({
    name,
    value: "100",
    style: { setProperty() {} },
    listeners: {},
    addEventListener(type, handler) { this.listeners[type] = handler; },
    querySelector() { return null; },
    setPointerCapture() {},
    getBoundingClientRect() { return { width: 100 }; },
    focus() {},
  });
  const preview = node("preview");
  const range = node("range");
  const pick = node("pick");
  const reset = node("reset");
  const closeButton = node("close");
  const backdrop = node("backdrop");
  const root = {
    className: "",
    innerHTML: "",
    attributes: {},
    setAttribute(name, value) { this.attributes[name] = value; },
    remove() { log.push("root.remove"); },
    querySelector(selector) {
      if (selector === ".portrait-editor__preview") return preview;
      if (selector === "[data-portrait-editor-scale]") return range;
      if (selector === "[data-portrait-editor-pick]") return pick;
      if (selector === "[data-portrait-editor-reset]") return reset;
      if (selector.startsWith("[data-portrait-editor-close]:not")) return closeButton;
      return null;
    },
    querySelectorAll(selector) {
      return selector === "[data-portrait-editor-close]" ? [backdrop, closeButton] : [];
    },
  };
  const document = {
    body: { append() {} },
    createElement: () => root,
    querySelector: () => null,
    getElementById: () => null,
    addEventListener(type, handler) { listeners.set(type, handler); log.push(`add:${type}`); },
    removeEventListener(type) { listeners.delete(type); log.push(`remove:${type}`); },
    dispatchEvent(event) { log.push(`dispatch:${event.type}`); return true; },
  };
  return { document, log, listeners, closeButton, backdrop, range };
}

function withFakeDom(run) {
  const previous = globalThis.document;
  const fake = makeFakeDom();
  globalThis.document = fake.document;
  try {
    return run(fake);
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
}

const relevant = (log) => log.filter((entry) =>
  entry === "root.remove" ||
  entry === "remove:sara:portrait-changed" ||
  entry === "dispatch:sara:portrait-changed");

test("closing the portrait editor with a button announces the saved view once, after the editor unsubscribes", () => {
  assert.ok(editorModule, "scripts/portrait-editor.js must exist");
  withFakeDom((fake) => {
    editorModule.openPortraitEditor("sara-velaris", "С");
    fake.closeButton.listeners.click();
    assert.deepEqual(relevant(fake.log), [
      "remove:sara:portrait-changed",
      "root.remove",
      "dispatch:sara:portrait-changed",
    ]);
  });
});

test("closing the editor with the backdrop or Escape announces the view as well", () => {
  assert.ok(editorModule, "scripts/portrait-editor.js must exist");
  withFakeDom((fake) => {
    editorModule.openPortraitEditor("sara-velaris", "С");
    fake.backdrop.listeners.click();
    assert.equal(fake.log.filter((entry) => entry === "dispatch:sara:portrait-changed").length, 1);
  });
  withFakeDom((fake) => {
    editorModule.openPortraitEditor("sara-velaris", "С");
    fake.listeners.get("keydown")({ key: "Escape" });
    assert.equal(fake.log.filter((entry) => entry === "dispatch:sara:portrait-changed").length, 1);
  });
});

test("changing the scale inside the editor does not announce anything until it is closed", () => {
  assert.ok(editorModule, "scripts/portrait-editor.js must exist");
  withFakeDom((fake) => {
    editorModule.openPortraitEditor("sara-velaris", "С");
    fake.range.value = "200";
    fake.range.listeners.input();
    assert.equal(fake.log.filter((entry) => entry === "dispatch:sara:portrait-changed").length, 0);
    fake.closeButton.listeners.click();
    assert.equal(fake.log.filter((entry) => entry === "dispatch:sara:portrait-changed").length, 1);
  });
});
