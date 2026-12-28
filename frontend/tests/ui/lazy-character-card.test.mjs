import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { character as aurelia } from "../../data/character.js";
import { getCharacterDescriptor } from "../../scripts/characters.js";
import * as registry from "../../scripts/character-registry.js";
import { normalizeCharacterState } from "../../scripts/storage.js";
import { choiceEmblem, renderCharacterChoice } from "../../scripts/render/character-choice.js";

const ID = "lazy-card-test";
const STORAGE_KEY = `character-sheet:${ID}:v1`;
const MEDIA = {
  type: "video",
  src: "./assets/lazy-card-test.mp4",
  poster: "./assets/lazy-card-test.webp",
  alt: "Тест",
};
const EMBLEMS = JSON.parse(
  readFileSync(new URL("../snapshots/picker/emblems.json", import.meta.url), "utf8"),
);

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

function install(savedStates = {}) {
  const names = ["document", "localStorage", "window"];
  const previous = Object.fromEntries(names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  const storage = {
    getItem: (key) => (key in savedStates ? savedStates[key] : null),
    setItem() {},
  };
  define("document", { createElement: (tag) => new FakeNode(tag) });
  define("localStorage", storage);
  define("window", { localStorage: storage });
  return () => {
    for (const name of names) {
      if (previous[name]) Object.defineProperty(globalThis, name, previous[name]);
      else delete globalThis[name];
    }
  };
}

function manifestEntry(overrides = {}) {
  return {
    id: ID,
    title: "Ленивая карточка",
    subtitle: "Универсал · Тест",
    level: 9,
    media: MEDIA,
    exportName: "lazy",
    load: async () => { throw new Error("data module must not load for the picker card"); },
    descriptor: {
      storageKey: STORAGE_KEY,
      rulesetId: "generic-2014",
      dataModule: `data/${ID}.js`,
      classModule: "generic",
      ui: { shell: "sheet", theme: "teal-slate" },
      capabilities: {
        battleConsole: false,
        techniques: false,
        spells: false,
        spellLibrary: false,
        infusions: false,
      },
      tabs: ["profile", "melee", "inventory", "lore"],
      persistence: { validator: "generic", schemaVersion: 1 },
    },
    ...overrides,
  };
}

function savedState(level) {
  const data = structuredClone(aurelia);
  data.profile.id = ID;
  data.profile.rulesetId = "generic-2014";
  data.profile.level = level;
  data.schemaVersion = 1;
  return JSON.stringify(normalizeCharacterState(data));
}

function choiceOf(id) {
  return registry.listCharacterChoices().find((item) => item.id === id);
}

test("a lazy manifest entry exposes level, media and class for its card", () => {
  registry.registerManifestEntry(manifestEntry());
  try {
    const choice = choiceOf(ID);
    assert.equal(choice.level, 9);
    assert.deepEqual(choice.media, MEDIA);
    assert.equal(choice.classModule, "generic");
  } finally {
    registry.unregisterManifestEntry(ID);
  }
});

test("a manifest entry without level and media gives null fields", () => {
  registry.registerManifestEntry(manifestEntry({ level: undefined, media: undefined }));
  try {
    const choice = choiceOf(ID);
    assert.equal(choice.level, null);
    assert.equal(choice.media, null);
  } finally {
    registry.unregisterManifestEntry(ID);
  }
});

test("the card of an unloaded character shows its default portrait, level and class emblem", () => {
  registry.registerManifestEntry(manifestEntry());
  const restore = install();
  try {
    const card = renderCharacterChoice(choiceOf(ID), { reducedMotion: false, loadPortrait: async () => null });
    assert.equal(getCharacterDescriptor(ID), null);
    assert.equal(card.dataset.portraitSource, "default");
    const [video] = all(card).filter((node) => node.tagName === "VIDEO");
    assert.ok(video, "default video");
    assert.match(video.src, /lazy-card-test\.mp4$/);
    assert.equal(byClass(card, "choice-level")[0].textContent, "Ур. 9");
    assert.equal(byClass(card, "choice-emblem")[0].innerHTML, choiceEmblem(ID, "generic"));
  } finally {
    restore();
    registry.unregisterManifestEntry(ID);
  }
});

test("the card reads the saved level by the storage key of the manifest descriptor", () => {
  registry.registerManifestEntry(manifestEntry());
  const restore = install({ [STORAGE_KEY]: savedState(11) });
  try {
    assert.equal(typeof registry.getManifestDescriptor, "function");
    assert.equal(registry.getManifestDescriptor(ID).id, ID);
    assert.equal(registry.getManifestDescriptor("no-such-hero"), null);
    const card = renderCharacterChoice(choiceOf(ID), { reducedMotion: false, loadPortrait: async () => null });
    assert.equal(byClass(card, "choice-level")[0].textContent, "Ур. 11");
  } finally {
    restore();
    registry.unregisterManifestEntry(ID);
  }
});

test("an invalid saved state falls back to the manifest level", () => {
  registry.registerManifestEntry(manifestEntry());
  const restore = install({ [STORAGE_KEY]: "{}" });
  try {
    const card = renderCharacterChoice(choiceOf(ID), { reducedMotion: false, loadPortrait: async () => null });
    assert.equal(byClass(card, "choice-level")[0].textContent, "Ур. 9");
  } finally {
    restore();
    registry.unregisterManifestEntry(ID);
  }
});

test("class emblems reuse the built-in emblems and unknown classes use the fallback", () => {
  assert.equal(choiceEmblem("anyone", "bard"), EMBLEMS.aurelia);
  assert.equal(choiceEmblem("anyone", "monk"), EMBLEMS["sara-velaris"]);
  assert.equal(choiceEmblem("anyone", "artificer"), EMBLEMS["edvin-kholt"]);
  assert.equal(choiceEmblem("anyone", "generic"), EMBLEMS.unknown);
  assert.equal(choiceEmblem("anyone"), EMBLEMS.unknown);
  assert.equal(choiceEmblem("aurelia", "monk"), EMBLEMS.aurelia);
});
