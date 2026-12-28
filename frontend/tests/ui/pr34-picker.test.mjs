import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const MODULE = "../../scripts/render/character-choice.js";
const VIEW_KEY = "character-sheet:portrait-view:v1";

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
  async fire(type, event = {}) {
    for (const listener of this.listeners.get(type) ?? []) await listener({ currentTarget: this, ...event });
  }
}

const all = (node) => [node, ...node.children.flatMap(all)];
const byClass = (root, name) => all(root).filter((node) => String(node.className).split(" ").includes(name));
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function define(name, value) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

function install(storedViews = null) {
  const previous = {
    document: Object.getOwnPropertyDescriptor(globalThis, "document"),
    localStorage: Object.getOwnPropertyDescriptor(globalThis, "localStorage"),
  };
  define("document", { createElement: (tag) => new FakeNode(tag) });
  define("localStorage", {
    getItem: (key) => (key === VIEW_KEY && storedViews ? JSON.stringify(storedViews) : null),
    setItem() {},
  });
  return () => {
    for (const name of ["document", "localStorage"]) {
      if (previous[name]) Object.defineProperty(globalThis, name, previous[name]);
      else delete globalThis[name];
    }
  };
}

async function load() {
  const module = await import(MODULE).catch(() => null);
  assert.ok(module?.renderCharacterChoice, "character-choice module is missing");
  return module.renderCharacterChoice;
}

const CHOICE = { id: "unknown-hero", title: "эдвин", subtitle: "Изобретатель" };

test("a choice card has an open button, an upload button and a hidden file input", async () => {
  const render = await load();
  const restore = install();
  try {
    const opened = [];
    const card = render(CHOICE, { level: 7, reducedMotion: false, loadPortrait: async () => null, onOpen: (id) => opened.push(id) });
    assert.equal(card.dataset.hero, "unknown-hero");
    const [open] = byClass(card, "character-picker__button");
    assert.equal(open.tagName, "BUTTON");
    assert.equal(byClass(open, "choice-level")[0].textContent, "Ур. 7");
    assert.equal(byClass(open, "choice-open")[0].textContent, "Открыть лист");
    assert.equal(all(open).filter((node) => node.tagName === "BUTTON").length, 1);
    const [upload] = byClass(card, "choice-upload");
    assert.equal(upload.getAttribute("aria-label"), "Загрузить портрет: эдвин");
    const [input] = byClass(card, "choice-upload-input");
    assert.equal(input.type, "file");
    assert.equal(input.accept, "image/*,video/mp4,video/webm");
    assert.equal(input.hidden, true);
    await open.fire("click");
    assert.deepEqual(opened, ["unknown-hero"]);
  } finally {
    restore();
  }
});

test("without a portrait the card shows the first letter of the name", async () => {
  const render = await load();
  const restore = install();
  try {
    const card = render(CHOICE, { reducedMotion: false, loadPortrait: async () => null });
    await tick();
    assert.equal(card.dataset.portraitSource, "none");
    assert.equal(byClass(card, "choice-art__initial")[0].textContent, "Э");
    assert.equal(byClass(card, "choice-level").length, 0);
  } finally {
    restore();
  }
});

test("a hero with a default video shows it and stops autoplay for reduced motion", async () => {
  const render = await load();
  const restore = install();
  try {
    const choice = { id: "aurelia", title: "Аурелия", subtitle: "Бард" };
    const playing = render(choice, { level: 13, reducedMotion: false, loadPortrait: async () => null });
    const [video] = all(playing).filter((node) => node.tagName === "VIDEO");
    assert.ok(video, "default video");
    assert.match(video.src, /portrait\.mp4$/);
    assert.equal(video.muted, true);
    assert.equal(video.loop, true);
    assert.equal(video.autoplay, true);
    assert.equal(playing.dataset.portraitSource, "default");
    const still = render(choice, { level: 13, reducedMotion: true, loadPortrait: async () => null });
    const [stillVideo] = all(still).filter((node) => node.tagName === "VIDEO");
    assert.equal(stillVideo.autoplay, false);
  } finally {
    restore();
  }
});

test("an uploaded portrait wins over the default and keeps the saved position and scale", async () => {
  const render = await load();
  const restore = install({ "unknown-hero": { x: 10, y: 0, scale: 2 } });
  try {
    const record = { blob: { size: 1 }, name: "me.gif", type: "image/gif" };
    const card = render(CHOICE, { reducedMotion: false, loadPortrait: async () => record, createObjectUrl: () => "blob:test" });
    await tick();
    assert.equal(card.dataset.portraitSource, "stored");
    const [image] = all(card).filter((node) => node.tagName === "IMG");
    assert.equal(image.src, "blob:test");
    assert.equal(image.style.width, "200%");
    assert.equal(image.style.left, "60%");
    const clip = render(CHOICE, {
      reducedMotion: false,
      loadPortrait: async () => ({ blob: { size: 1 }, name: "me.mp4", type: "video/mp4" }),
      createObjectUrl: () => "blob:clip",
    });
    await tick();
    assert.equal(all(clip).filter((node) => node.tagName === "VIDEO")[0].src, "blob:clip");
  } finally {
    restore();
  }
});

test("choosing a file saves it for that hero and refreshes the card", async () => {
  const render = await load();
  const restore = install();
  try {
    const saved = [];
    const notified = [];
    let stored = null;
    const card = render(CHOICE, {
      reducedMotion: false,
      loadPortrait: async () => stored,
      savePortrait: async (id, file) => { saved.push([id, file.name]); stored = { blob: file, name: file.name, type: file.type }; return { ok: true }; },
      createObjectUrl: () => "blob:new",
      onPortraitSaved: (id) => notified.push(id),
    });
    const [input] = byClass(card, "choice-upload-input");
    input.files = [{ name: "face.png", type: "image/png", size: 10 }];
    await input.fire("change");
    await tick();
    assert.deepEqual(saved, [["unknown-hero", "face.png"]]);
    assert.deepEqual(notified, ["unknown-hero"]);
    assert.equal(card.dataset.portraitSource, "stored");
    assert.equal(byClass(card, "choice-note")[0].hidden, true);
  } finally {
    restore();
  }
});

test("a too large or unsupported file shows a short note and is not announced as saved", async () => {
  const render = await load();
  const restore = install();
  try {
    const notified = [];
    const saves = [];
    const card = render(CHOICE, {
      reducedMotion: false,
      loadPortrait: async () => null,
      savePortrait: async (id, file) => { saves.push(file.name); return { ok: false, reason: "too-large" }; },
      onPortraitSaved: (id) => notified.push(id),
    });
    const [input] = byClass(card, "choice-upload-input");
    const [note] = byClass(card, "choice-note");
    input.files = [{ name: "big.png", type: "image/png", size: 99999999 }];
    await input.fire("change");
    await tick();
    assert.equal(note.hidden, false);
    assert.equal(note.textContent, "Файл больше 12 МБ.");
    input.files = [{ name: "notes.txt", type: "text/plain", size: 5 }];
    await input.fire("change");
    await tick();
    assert.equal(note.textContent, "Подходят изображения, GIF, MP4 и WebM.");
    assert.deepEqual(saves, ["big.png"]);
    assert.deepEqual(notified, []);
  } finally {
    restore();
  }
});

test("the picker in app.js builds its cards with the shared module and refreshes the open sheet after an upload", () => {
  const app = readFileSync("scripts/app.js", "utf8");
  assert.match(app, /import \{ renderCharacterChoice \} from "\.\/render\/character-choice\.js";/);
  assert.match(app, /choices\.append\(renderCharacterChoice\(choice, \{\s*onOpen: \(\) => selectCharacter\(choice\.id\),\s*onPortraitSaved: resetPortraitForCharacter,\s*\}\)\);/);
  assert.doesNotMatch(app, /className = "character-picker__button"/);
});

test("styles: the picker card shows a portrait frame with the same ratio as the hero portrait", () => {
  const css = readFileSync("styles/characters.css", "utf8").replace(/\r\n/g, "\n");
  const rule = (selector) => {
    const start = css.indexOf(`${selector} {`);
    assert.ok(start >= 0, `missing rule: ${selector}`);
    return css.slice(start).match(/\{([^}]*)\}/)[1];
  };
  assert.match(rule(".character-picker__button .choice-art"), /aspect-ratio: 3 \/ 4;/);
  assert.match(rule(".character-picker__button .choice-art"), /overflow: hidden;/);
  assert.match(rule(".choice-art__media"), /position: absolute;/);
  assert.match(rule(".choice-art__media"), /transform: translate\(-50%, -50%\);/);
  assert.match(rule(".choice-upload"), /min-width: 44px;/);
  assert.match(rule(".choice-upload"), /min-height: 44px;/);
  assert.match(rule(".character-picker__card"), /position: relative;/);
});
