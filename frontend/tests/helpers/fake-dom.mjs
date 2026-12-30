export class FakeNode {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase();
    this.doc = doc;
    this.children = [];
    this.parentNode = null;
    this.attributes = new Map();
    this.listeners = new Map();
    this.style = { cssText: "", display: "" };
    this.className = "";
    this.textContent = "";
    this.hidden = false;
    this.type = "";
  }

  removeAttribute(name) {
    this.attributes.delete(name);
  }

  replaceChildren() {
    for (const child of this.children) child.parentNode = null;
    this.children = [];
  }

  focus() {
    this.doc.focused = this;
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  appendChild(child) {
    child.remove();
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  remove() {
    if (!this.parentNode) return;
    this.parentNode.children = this.parentNode.children.filter((child) => child !== this);
    this.parentNode = null;
  }

  addEventListener(type, listener) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  async fire(type, event = {}) {
    for (const listener of this.listeners.get(type) ?? []) await listener({ ...event });
  }

  matches(selector) {
    const attribute = selector.match(/^\[([\w-]+)\]$/);
    if (attribute) return this.attributes.has(attribute[1]);
    if (selector.startsWith(".")) return this.className.split(/\s+/).includes(selector.slice(1));
    return this.tagName === selector.toUpperCase();
  }

  all(selector, found = []) {
    for (const child of this.children) {
      if (child.matches(selector)) found.push(child);
      child.all(selector, found);
    }
    return found;
  }

  querySelector(selector) {
    return this.all(selector)[0] ?? null;
  }
}

export function createFakeDocument() {
  const doc = {};
  doc.createElement = (tag) => new FakeNode(tag, doc);
  doc.body = new FakeNode("body", doc);
  doc.querySelector = (selector) => doc.body.querySelector(selector);
  return doc;
}
