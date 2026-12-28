import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { getCharacterDescriptor, unregisterCharacterDescriptor } from "../../scripts/characters.js";
import * as registry from "../../scripts/character-registry.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import { getState, openCharacterSession } from "../../scripts/state.js";
import { loadCharacterState, saveCharacterState } from "../../scripts/storage.js";
import { renderCharacterChoice } from "../../scripts/render/character-choice.js";
import { renderProfile, resetProfileEditing } from "../../scripts/render/render-profile.js";
import { isSaraUxV12, setSaraUxV12 } from "../../scripts/render/shared/sara-ux-flag.js";
import { buildManifest } from "../../tools/character-tools.mjs";
import { scaffoldCharacter } from "../../tools/character-scaffold.mjs";

class FakeNode {
  constructor(tagName) {
    this.tagName = String(tagName).toUpperCase();
    this.children = [];
    this.dataset = {};
    this.style = {};
    this.attributes = new Map();
    this.listeners = new Map();
    this.className = "";
    this.textContent = "";
    this.hidden = false;
  }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = [...nodes]; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  addEventListener(type, listener) { this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]); }
}

const all = (node) => [node, ...node.children.flatMap(all)];
const byClass = (root, name) => all(root).filter((node) => String(node.className).split(" ").includes(name));

function define(name, value) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

function installCardDom() {
  const names = ["document", "localStorage"];
  const previous = Object.fromEntries(names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  define("document", { createElement: (tag) => new FakeNode(tag) });
  define("localStorage", { getItem: () => null, setItem() {} });
  return () => {
    for (const name of names) {
      if (previous[name]) Object.defineProperty(globalThis, name, previous[name]);
      else delete globalThis[name];
    }
  };
}

function renderProfileHtml(character) {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const previousV12 = isSaraUxV12();
  setSaraUxV12(true);
  globalThis.document = {
    activeElement: null,
    querySelectorAll: () => [],
    querySelector: (selector) => selector === ".page"
      ? { dataset: { characterId: character.profile.id } }
      : null,
  };
  globalThis.window = {
    matchMedia: () => ({ matches: true, addEventListener() {}, addListener() {} }),
  };
  try {
    resetProfileEditing(character.profile.id);
    const root = { innerHTML: "" };
    renderProfile(root, structuredClone(character), getDerivedStats(character));
    return root.innerHTML;
  } finally {
    setSaraUxV12(previousV12);
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
}

async function createRoot() {
  const root = await mkdtemp(join(tmpdir(), "character-acceptance-"));
  await mkdir(join(root, "data"), { recursive: true });
  await mkdir(join(root, "assets"), { recursive: true });
  await mkdir(join(root, "scripts"), { recursive: true });
  await writeFile(join(root, "package.json"), JSON.stringify({ type: "module" }));
  return root;
}

const FIRST = {
  id: "acceptance-hero",
  name: "Тестовый герой",
  className: "Воин",
  subclass: "Чемпион",
  level: 5,
  theme: "steel-brass",
};
const SECOND = { ...FIRST, id: "acceptance-second", name: "Второй герой", level: 9, theme: "teal-slate" };

function registerEntry(root, entry) {
  registry.registerManifestEntry({
    id: entry.id,
    title: entry.title,
    subtitle: entry.subtitle,
    level: entry.level,
    media: entry.media,
    exportName: entry.exportName,
    descriptor: entry.descriptor,
    load: () => import(pathToFileURL(join(root, entry.file)).href),
  });
}

function cleanup(ids) {
  for (const id of ids) {
    registry.unregisterManifestEntry(id);
    unregisterCharacterDescriptor(id);
  }
  openCharacterSession("aurelia", () => ({ status: "missing" }));
}

test("a scaffolded generic character goes through the whole standard path", async () => {
  const root = await createRoot();
  const restoreDom = installCardDom();
  try {
    await scaffoldCharacter({ projectRoot: root, options: FIRST });
    const built = await buildManifest({ projectRoot: root });
    assert.equal(built.ok, true, built.problems.join("\n"));
    const [entry] = built.entries;
    registerEntry(root, entry);

    const choice = registry.listCharacterChoices().find((item) => item.id === FIRST.id);
    assert.equal(choice.level, 5);
    assert.equal(choice.classModule, "generic");
    const card = renderCharacterChoice(choice, { reducedMotion: false, loadPortrait: async () => null });
    assert.equal(getCharacterDescriptor(FIRST.id), null);
    assert.equal(card.dataset.portraitSource, "none");
    assert.equal(byClass(card, "choice-level")[0].textContent, "Ур. 5");
    assert.equal(byClass(card, "choice-art__initial")[0].textContent, "Т");
    assert.ok(all(card).some((node) => node.textContent === "Тестовый герой"));

    const descriptor = await registry.ensureCharacterLoaded(FIRST.id);
    assert.equal(getCharacterDescriptor(FIRST.id), descriptor);
    assert.equal(descriptor.classModule, "generic");

    const opened = openCharacterSession(FIRST.id, () => ({ status: "missing" }));
    assert.equal(opened.status, "missing");
    assert.equal(getState().profile.id, FIRST.id);
    const derived = getDerivedStats(getState());
    assert.equal(derived.level, 5);
    assert.equal(derived.bardicInspiration, null);
    assert.deepEqual(derived.spellSlots, []);
    assert.equal(derived.armorClass, 10);

    const values = new Map();
    const storage = {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, String(value)),
      removeItem: (key) => values.delete(key),
    };
    const saved = saveCharacterState(getState(), descriptor, { storage });
    assert.equal(saved.ok, true, saved.error?.message);
    const loaded = loadCharacterState(descriptor, { storage });
    assert.equal(loaded.status, "loaded");
    assert.equal(loaded.state.profile.id, FIRST.id);

    const html = renderProfileHtml(getState());
    assert.match(html, /<h2>Профиль<\/h2>/);
    assert.match(html, /Воин · Чемпион/);
  } finally {
    restoreDom();
    cleanup([FIRST.id]);
    await rm(root, { recursive: true, force: true });
  }
});

test("two scaffolded characters coexist with separate storage records", async () => {
  const root = await createRoot();
  try {
    await scaffoldCharacter({ projectRoot: root, options: FIRST });
    await scaffoldCharacter({ projectRoot: root, options: SECOND });
    const built = await buildManifest({ projectRoot: root });
    assert.equal(built.ok, true, built.problems.join("\n"));
    for (const entry of built.entries) registerEntry(root, entry);
    const first = await registry.ensureCharacterLoaded(FIRST.id);
    const second = await registry.ensureCharacterLoaded(SECOND.id);
    assert.notEqual(first.storageKey, second.storageKey);

    const values = new Map();
    const storage = {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, String(value)),
      removeItem: (key) => values.delete(key),
    };
    openCharacterSession(FIRST.id, () => ({ status: "missing" }));
    assert.equal(saveCharacterState(getState(), first, { storage }).ok, true);
    assert.equal(loadCharacterState(second, { storage }).status, "missing");
    openCharacterSession(SECOND.id, () => ({ status: "missing" }));
    assert.equal(saveCharacterState(getState(), second, { storage }).ok, true);
    assert.equal(values.size, 2);
    assert.equal(loadCharacterState(first, { storage }).state.profile.id, FIRST.id);
    assert.equal(loadCharacterState(second, { storage }).state.profile.id, SECOND.id);
    assert.equal(getDerivedStats(getState()).level, 9);
  } finally {
    cleanup([FIRST.id, SECOND.id]);
    await rm(root, { recursive: true, force: true });
  }
});

test("a manifest entry with an unknown ruleset or theme is rejected before it reaches the picker", async () => {
  const root = await createRoot();
  try {
    await scaffoldCharacter({ projectRoot: root, options: FIRST });
    const built = await buildManifest({ projectRoot: root });
    const [entry] = built.entries;
    for (const descriptor of [
      { ...entry.descriptor, rulesetId: "future-ruleset" },
      { ...entry.descriptor, ui: { shell: "sheet", theme: "neon" } },
    ]) {
      assert.throws(() => registerEntry(root, { ...entry, descriptor }), /Invalid manifest entry/);
      assert.equal(registry.listCharacterChoices().some((item) => item.id === FIRST.id), false);
    }
  } finally {
    cleanup([FIRST.id]);
    await rm(root, { recursive: true, force: true });
  }
});
