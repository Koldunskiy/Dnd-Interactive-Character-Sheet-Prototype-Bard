import test from "node:test";
import assert from "node:assert/strict";
import { openPortraitEditor } from "../../scripts/portrait-editor.js";

const VIEW_KEY = "character-sheet:portrait-view:v1";

class FakeElement {
  constructor(tagName = "div", ownerDocument = null) {
    this.tagName = String(tagName).toUpperCase();
    this.ownerDocument = ownerDocument;
    this.parentNode = null;
    this.children = [];
    this.attributes = {};
    this.dataset = {};
    this.listeners = {};
    this.className = "";
    this.hidden = false;
    this.removed = false;
    this.value = "";
    this._textContent = "";
    this.selectorMap = new Map();
    this.selectorAllMap = new Map();
    this.classList = {
      add: () => {},
      remove: () => {},
    };
    this.style = {
      setProperty: (name, value) => {
        this.style[name] = String(value);
      },
    };
  }

  setAttribute(name, value) { this.attributes[name] = String(value); }
  addEventListener(name, handler) {
    if (!this.listeners[name]) this.listeners[name] = [];
    this.listeners[name].push(handler);
  }
  removeEventListener(name, handler) {
    const list = this.listeners[name];
    if (!list) return;
    this.listeners[name] = list.filter((item) => item !== handler);
  }
  emit(name, event = {}) {
    for (const handler of this.listeners[name] ?? []) handler({ type: name, target: this, ...event });
  }
  append(...items) {
    for (const item of items) {
      if (!item) continue;
      item.parentNode = this;
      this.children.push(item);
      if (this.ownerDocument && item.className === "portrait-editor") this.ownerDocument.editorRoot = item;
    }
  }
  prepend(...items) {
    for (const item of [...items].reverse()) {
      if (!item) continue;
      item.parentNode = this;
      this.children.unshift(item);
    }
  }
  remove() {
    this.removed = true;
    if (this.parentNode?.children) {
      this.parentNode.children = this.parentNode.children.filter((child) => child !== this);
    }
    if (this.ownerDocument?.editorRoot === this) this.ownerDocument.editorRoot = null;
  }
  querySelector(selector) { return this.selectorMap.get(selector) ?? null; }
  querySelectorAll(selector) { return this.selectorAllMap.get(selector) ?? []; }
  matches(selector) {
    return selector === ".sara-tab-heading .ava" ? false : false;
  }
  getBoundingClientRect() { return { width: 100 }; }
  setPointerCapture() {}
  focus() {}
  get textContent() { return this._textContent; }
  set textContent(value) { this._textContent = String(value); }
  set innerHTML(markup) {
    this._innerHTML = String(markup);
    if (!this._innerHTML.includes("portrait-editor__panel")) return;
    const initialMatch = this._innerHTML.match(/<span class="ava-initial">([^<]*)<\/span>/);
    const initialText = initialMatch?.[1] ?? "";
    const backdrop = new FakeElement("div", this.ownerDocument);
    backdrop.className = "portrait-editor__backdrop";
    backdrop.dataset.portraitEditorClose = "";
    const preview = new FakeElement("div", this.ownerDocument);
    preview.className = "portrait-editor__preview ava";
    preview.dataset.portraitPick = "";
    const initial = new FakeElement("span", this.ownerDocument);
    initial.className = "ava-initial";
    initial.textContent = initialText;
    preview.selectorMap.set(".ava-media", null);
    preview.selectorMap.set(".ava-initial", initial);
    const range = new FakeElement("input", this.ownerDocument);
    range.dataset.portraitEditorScale = "";
    range.value = "100";
    const pick = new FakeElement("button", this.ownerDocument);
    pick.dataset.portraitEditorPick = "";
    const reset = new FakeElement("button", this.ownerDocument);
    reset.dataset.portraitEditorReset = "";
    const close = new FakeElement("button", this.ownerDocument);
    close.dataset.portraitEditorClose = "";
    this.selectorMap.set(".portrait-editor__preview", preview);
    this.selectorMap.set("[data-portrait-editor-scale]", range);
    this.selectorMap.set("[data-portrait-editor-pick]", pick);
    this.selectorMap.set("[data-portrait-editor-reset]", reset);
    this.selectorMap.set("[data-portrait-editor-close]:not(.portrait-editor__backdrop)", close);
    this.selectorMap.set(".portrait-editor__backdrop", backdrop);
    this.selectorMap.set(".ava[data-portrait-pick]", preview);
    this.selectorAllMap.set("[data-portrait-editor-close]", [backdrop, close]);
  }
  get innerHTML() { return this._innerHTML ?? ""; }
}

function withEditorEnv(run) {
  const previousDocument = globalThis.document;
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const previousCustomEvent = globalThis.CustomEvent;
  const dispatched = [];
  const storage = new Map();
  const listeners = new Map();
  const document = {
    editorRoot: null,
    body: new FakeElement("body"),
    createElement(tagName) {
      return new FakeElement(tagName, this);
    },
    querySelector(selector) {
      if (selector === ".portrait-editor") return this.editorRoot;
      if (selector === ".sara-head__ava") return null;
      return null;
    },
    getElementById() { return null; },
    addEventListener(name, handler) {
      const list = listeners.get(name) ?? [];
      list.push(handler);
      listeners.set(name, list);
    },
    removeEventListener(name, handler) {
      const list = listeners.get(name) ?? [];
      listeners.set(name, list.filter((item) => item !== handler));
    },
    dispatchEvent(event) {
      dispatched.push(event);
      for (const handler of listeners.get(event?.type) ?? []) handler(event);
      return true;
    },
    fire(name, event = {}) {
      for (const handler of listeners.get(name) ?? []) handler({ type: name, ...event });
    },
  };
  document.body.ownerDocument = document;
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key) => (storage.has(key) ? storage.get(key) : null),
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: (key) => storage.delete(key),
    },
  });
  globalThis.document = document;
  globalThis.CustomEvent = class CustomEvent {
    constructor(type, options = {}) {
      this.type = type;
      this.detail = options.detail;
    }
  };
  try {
    return run({
      document,
      getSavedView: () => JSON.parse(storage.get(VIEW_KEY) ?? "{}"),
      changedEvents: () => dispatched.filter((event) => event?.type === "sara:portrait-changed"),
    });
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousStorage) Object.defineProperty(globalThis, "localStorage", previousStorage);
    else delete globalThis.localStorage;
    if (previousCustomEvent === undefined) delete globalThis.CustomEvent;
    else globalThis.CustomEvent = previousCustomEvent;
  }
}

test("closing button announces the saved portrait view on close", () => {
  withEditorEnv(({ document, changedEvents }) => {
    openPortraitEditor("sara-velaris", "С");
    const editor = document.querySelector(".portrait-editor");
    assert.ok(editor);
    const closeButton = editor.querySelector("[data-portrait-editor-close]:not(.portrait-editor__backdrop)");
    closeButton.emit("click");
    assert.equal(document.querySelector(".portrait-editor"), null);
    assert.equal(changedEvents().length, 1);
  });
});

test("backdrop click or Escape announces the saved portrait view on close", () => {
  withEditorEnv(({ document, changedEvents }) => {
    openPortraitEditor("sara-velaris", "С");
    const first = document.querySelector(".portrait-editor");
    first.querySelector(".portrait-editor__backdrop").emit("click");
    assert.equal(changedEvents().length, 1);

    openPortraitEditor("sara-velaris", "С");
    document.fire("keydown", { key: "Escape" });
    assert.equal(document.querySelector(".portrait-editor"), null);
    assert.equal(changedEvents().length, 2);
  });
});

test("changing scale keeps the save and announces the saved portrait view on close", () => {
  withEditorEnv(({ document, getSavedView, changedEvents }) => {
    openPortraitEditor("sara-velaris", "С");
    const editor = document.querySelector(".portrait-editor");
    const scale = editor.querySelector("[data-portrait-editor-scale]");
    scale.value = "150";
    scale.emit("input");
    assert.equal(getSavedView()["sara-velaris"]?.scale, 1.5);
    editor.querySelector("[data-portrait-editor-close]:not(.portrait-editor__backdrop)").emit("click");
    assert.equal(changedEvents().length, 1);
  });
});
