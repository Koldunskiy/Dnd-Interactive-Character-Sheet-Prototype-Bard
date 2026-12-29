import test from "node:test";
import assert from "node:assert/strict";
import { MAST_WIDE_QUERY, activeChapter, bindMasthead, placeTabs, syncMasthead } from "../../scripts/ui/masthead.js";

function fakeDoc({ active = "spells", label = "Магия", chapters = {} } = {}) {
  const button = {
    dataset: { tab: active },
    querySelector: (selector) => (selector === ".tab-btn__label" ? { textContent: ` ${label} ` } : null),
  };
  const panels = new Map(Object.entries(chapters).map(([id, text]) => [
    id,
    { querySelector: (selector) => (selector === ".chapter > h2" ? { textContent: text } : null) },
  ]));
  return {
    querySelector(selector) {
      if (selector === ".tab-btn.is-active[data-tab]") return active ? button : null;
      const match = selector.match(/^\.tab-panel\[data-panel="([^"]+)"\]$/);
      return match ? panels.get(match[1]) ?? null : null;
    },
  };
}

function fakeParent() {
  return {
    children: [],
    querySelector(selector) {
      return this.children.find((child) => child.matches?.(selector)) ?? null;
    },
    insertBefore(node, ref) {
      const old = node.parentElement;
      if (old) old.children.splice(old.children.indexOf(node), 1);
      const index = ref ? this.children.indexOf(ref) : -1;
      if (index >= 0) this.children.splice(index, 0, node);
      else this.children.push(node);
      node.parentElement = this;
    },
    append(node) {
      this.insertBefore(node, null);
    },
  };
}

test("PR34-MAST: the active chapter takes its title from the chapter heading, the Actions tab from its label", () => {
  const chapters = { lore: "История и заметки", melee: "Бой" };
  assert.deepEqual(activeChapter(fakeDoc({ active: "lore", label: "Лор", chapters })), { id: "lore", title: "История и заметки" });
  assert.deepEqual(activeChapter(fakeDoc({ active: "melee", label: "Действия", chapters })), { id: "melee", title: "Действия" });
  assert.deepEqual(activeChapter(fakeDoc({ active: "profile", label: "Герой" })), { id: "profile", title: "Герой" });
  assert.deepEqual(activeChapter(fakeDoc({ active: "" })), { id: "", title: "" });
});

test("PR34-MAST: the header mirrors the active chapter", () => {
  const heading = { textContent: "" };
  const topbar = { dataset: {}, querySelector: (selector) => (selector === ".mast-title" ? heading : null) };
  syncMasthead(topbar, fakeDoc({ active: "spells", label: "Магия", chapters: { spells: "Магия" } }));
  assert.equal(topbar.dataset.chapter, "spells");
  assert.equal(heading.textContent, "Магия");
  syncMasthead(topbar, fakeDoc({ active: "" }));
  assert.equal("chapter" in topbar.dataset, false);
  assert.equal(heading.textContent, "");
});

test("PR34-MAST: tabs move into the header on wide screens and back on narrow ones", () => {
  const topbar = fakeParent();
  const content = fakeParent();
  const title = { matches: (selector) => selector === ".mast-title" };
  const panels = { matches: (selector) => selector === ".tab-panels" };
  const nav = {};
  topbar.append(title);
  content.append(nav);
  content.append(panels);
  assert.equal(placeTabs(topbar, nav, content, true), true);
  assert.equal(nav.parentElement, topbar);
  assert.deepEqual(topbar.children, [nav, title]);
  assert.equal(placeTabs(topbar, nav, content, true), false);
  assert.equal(placeTabs(topbar, nav, content, false), true);
  assert.deepEqual(content.children, [nav, panels]);
  assert.equal(placeTabs(topbar, nav, content, false), false);
  assert.equal(placeTabs(null, nav, content, true), false);
});

test("PR34-MAST: bindMasthead creates one title, places the tabs, follows the media query and is idempotent", () => {
  const topbar = fakeParent();
  topbar.dataset = {};
  const content = fakeParent();
  const nav = {};
  const panels = { matches: (selector) => selector === ".tab-panels" };
  content.append(nav);
  content.append(panels);
  const doc = {
    createElement: () => ({ className: "", textContent: "", matches: (selector) => selector === ".mast-title" }),
    querySelector: (selector) => ({ "nav.tabs": nav, ".content": content })[selector] ?? null,
  };
  const query = { matches: true, addEventListener: (type, handler) => { query.onchange = handler; } };
  const observed = [];
  const win = {
    matchMedia: (text) => { query.text = text; return query; },
    MutationObserver: class { constructor(callback) { observed.push(callback); } observe() {} },
  };
  assert.equal(bindMasthead(topbar, doc, win), true);
  assert.equal(query.text, MAST_WIDE_QUERY);
  assert.equal(topbar.children.length, 2);
  assert.equal(topbar.children[0], nav);
  assert.equal(observed.length, 1);
  assert.equal(bindMasthead(topbar, doc, win), false);
  assert.equal(topbar.children.length, 2);
  query.matches = false;
  query.onchange();
  assert.deepEqual(content.children, [nav, panels]);
  assert.equal(bindMasthead({}, doc, win), false);
});
