import test from "node:test";
import assert from "node:assert/strict";
import { sara } from "../../data/sara.js";

class FakeElement {
  constructor(tagName = "div") {
    this.tagName = tagName.toUpperState?.() ?? tagName.toUpperCase();
    this.children = [];
    this.dataset = {};
    this.className = "";
    this.classList = { add: () => {} };
    this.listeners = {};
  }
  setAttribute(name, value) { if (name === "aria-modal") this.ariaModal = value; else this[name] = value; }
  addEventListener(name, handler) { this.listeners[name] = handler; }
  appendChild(child) { this.children.push(child); return child; }
  remove() { this.removed = true; }
  querySelector(selector) {
    const found = {
      "[data-confirm-sheet-title]": this.titleElement,
      "[data-confirm-sheet-message]": this.messageElement,
      "[data-confirm-sheet-cancel]": this.cancelButton,
      "[data-confirm-sheet-confirm]": this.confirmButton,
      "[data-confirm-sheet-backdrop]": this.backdrop,
    }[selector];
    if (found) return found;
    return this.children.find((child) => child.matches?.(selector)) ?? null;
  }
  matches(selector) {
    if (selector === "[data-confirm-sheet-cancel]") return this.dataConfirmCancel;
    if (selector === "[data-confirm-sheet-confirm]") return this.dataConfirmConfirm;
    if (selector === "[data-confirm-sheet-backdrop]") return this.dataConfirmBackdrop;
    return false;
  }
  focus() { this.focused = true; }
  set innerHTML(value) {
    this.titleElement = new FakeElement("h2");
    this.messageElement = new FakeElement("p");
    this.cancelButton = new FakeElement("button");
    this.cancelButton.dataConfirmCancel = true;
    this.confirmButton = new FakeElement("button");
    this.confirmButton.dataConfirmConfirm = true;
    this.backdrop = new FakeElement("div");
    this.backdrop.dataConfirmBackdrop = true;
  }
  get innerHTML() { return ""; }
  get textContent() { return this._textContent ?? ""; }
  set textContent(value) { this._textContent = value; }
}

function installFakeDom() {
  const body = new FakeElement("body");
  const document = {
    body,
    createElement: (tagName) => new FakeElement(tagName),
  };
  globalThis.document = document;
  return { body, document };
}

test("U0.1/U0.3 native confirmation is synchronous and grant is scoped", async () => {
  const mod = await import("../../scripts/ui/confirm-sheet.js");
  mod.setConfirmationMode("native");
  let decisions = [];
  globalThis.window = { confirm: (message) => { decisions.push(message); return true; } };
  mod.askConfirmation({ message: "native" }, (ok) => decisions.push(ok));
  assert.deepEqual(decisions, ["native", true]);

  globalThis.window.confirm = () => false;
  assert.equal(mod.requestConfirmation("decline"), false);
  mod.withConfirmationGrant(() => {
    assert.equal(mod.requestConfirmation("grant one"), true);
    assert.equal(mod.requestConfirmation("grant two"), true);
  });
  assert.equal(mod.requestConfirmation("must fallback"), false);
  assert.throws(() => mod.withConfirmationGrant(() => {
    assert.equal(mod.requestConfirmation("grant before exception"), true);
    throw new Error("boom");
  }), /boom/);
  assert.equal(mod.requestConfirmation("grant cleared after exception"), false);
});

test("U0.1 sheet confirm, cancel, Escape and repeat-call behavior", async () => {
  installFakeDom();
  const mod = await import("../../scripts/ui/confirm-sheet.js");
  mod.setConfirmationMode("sheet");
  globalThis.window = {};

  let confirmed;
  mod.askConfirmation({ message: "confirm?" }, (ok) => { confirmed = ok; });
  const firstSheet = globalThis.document.body.children.at(-1);
  firstSheet.confirmButton.listeners.click();
  assert.equal(confirmed, true);

  mod.askConfirmation({ message: "cancel?" }, (ok) => { confirmed = ok; });
  const cancelSheet = globalThis.document.body.children.at(-1);
  cancelSheet.cancelButton.listeners.click();
  assert.equal(confirmed, false);

  mod.askConfirmation({ message: "escape?" }, (ok) => { confirmed = ok; });
  const escapeSheet = globalThis.document.body.children.at(-1);
  escapeSheet.listeners.keydown({ key: "Escape", preventDefault() {} });
  assert.equal(confirmed, false);

  mod.askConfirmation({ message: "first" }, (ok) => { confirmed = ok; });
  mod.askConfirmation({ message: "second" }, (ok) => { confirmed = ok; });
  assert.equal(confirmed, false);
});

test("U0.2 inventory removal uses scoped grant and rejects outside grant", async () => {
  const mod = await import("../../scripts/ui/confirm-sheet.js");
  const { createActionHandlers } = await import("../../scripts/action-handlers.js");
  mod.setConfirmationMode("native");
  globalThis.window = { confirm: () => false };
  const handlers = createActionHandlers({ resetState: () => {} });
  const draft = structuredClone(sara);
  draft.inventory.items = [{ id: "remove-me", name: "Удалить меня", quantity: 1 }];
  const target = { dataset: { itemId: "remove-me" } };

  mod.withConfirmationGrant(() => handlers["inventory-remove-item"](draft, target));
  assert.equal(draft.inventory.items.length, 0);

  draft.inventory.items = [{ id: "keep-me", name: "Оставить меня", quantity: 1 }];
  target.dataset.itemId = "keep-me";
  handlers["inventory-remove-item"](draft, target);
  assert.equal(draft.inventory.items.length, 1);
});
