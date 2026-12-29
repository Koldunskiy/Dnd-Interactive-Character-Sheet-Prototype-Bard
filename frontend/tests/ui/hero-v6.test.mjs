import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { setAvatarMedia } from "../../scripts/portrait-avatar.js";

const heroModule = await import("../../scripts/hero-portrait.js").catch(() => null);
const css = fs.readFileSync("styles/sara-ux-sheet-tab.css", "utf8");
const VIEW_KEY = "character-sheet:portrait-view:v1";

function makeNode(tag) {
  return {
    tagName: tag.toUpperCase(),
    className: "",
    textContent: "",
    children: [],
    attributes: {},
    listeners: {},
    dataset: {},
    style: {},
    naturalWidth: 0,
    videoWidth: 0,
    paused: false,
    setAttribute(name, value) { this.attributes[name] = value; },
    addEventListener(name, handler) { this.listeners[name] = handler; },
    append(...items) { this.children.push(...items); },
    replaceChildren(...items) { this.children = items; },
    play() { this.paused = false; return Promise.resolve(); },
    pause() { this.paused = true; },
  };
}

function texts(node) {
  return [node.textContent, ...(node.children ?? []).flatMap(texts)].filter(Boolean);
}

function withDom(storage, run) {
  const previousDocument = globalThis.document;
  const storageDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const root = makeNode("div");
  let replaced = 0;
  const originalReplace = root.replaceChildren;
  root.replaceChildren = function replaceTracked(...items) {
    replaced += 1;
    return originalReplace.apply(this, items);
  };
  globalThis.document = {
    getElementById: (id) => (id === "heroPortrait" ? root : null),
    createElement: (tag) => makeNode(tag),
  };
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    writable: true,
    value: { getItem: (key) => (key === VIEW_KEY ? JSON.stringify(storage) : null) },
  });
  try {
    return run(root, () => replaced);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (storageDescriptor) Object.defineProperty(globalThis, "localStorage", storageDescriptor);
    else delete globalThis.localStorage;
  }
}

const SARA = {
  profile: {
    id: "sara-velaris",
    name: "Сара",
    className: "Монах (Alternate Monk)",
    subclass: "Открытая ладонь",
    race: "Юань-ти (чистокровная)",
    background: "Преступник",
    level: 13,
  },
};

test("clampHeroView keeps the 3:4 frame covered: scale 1..3 and bounded offsets", () => {
  const { clampHeroView } = heroModule ?? {};
  assert.equal(typeof clampHeroView, "function", "clampHeroView must be exported");
  const pick = ({ scale, x, y }) => ({ scale, x, y });
  assert.deepEqual(pick(clampHeroView({ x: 50, y: 50, scale: 0.5 }, 0.75)), { scale: 1, x: 0, y: 0 });
  assert.equal(clampHeroView({ scale: 9 }, 0.75).scale, 3);
  const wide = clampHeroView({ x: 80, y: 80, scale: 1 }, 1.5);
  assert.equal(wide.x, 50);
  assert.equal(wide.y, 0);
  assert.equal(wide.widthPercent, 200);
  assert.equal(wide.heightPercent, 100);
  const tall = clampHeroView({ x: 0, y: -90, scale: 1 }, 0.5);
  assert.equal(tall.y, -25);
  assert.equal(tall.heightPercent, 150);
});

test("applyHeroView writes size and position and ignores nodes without style", () => {
  const { applyHeroView } = heroModule ?? {};
  assert.equal(typeof applyHeroView, "function", "applyHeroView must be exported");
  const media = makeNode("img");
  applyHeroView(media, { x: 10, y: 0, scale: 1 }, 1.5);
  assert.deepEqual(
    { width: media.style.width, height: media.style.height, left: media.style.left, top: media.style.top },
    { width: "200%", height: "100%", left: "60%", top: "50%" },
  );
  assert.equal(applyHeroView({}, { x: 0, y: 0, scale: 1 }, 1), null);
});

test("the hero portrait applies the saved view and rebuilds when the view changes", () => {
  assert.ok(heroModule, "scripts/hero-portrait.js must exist");
  const storage = { "sara-velaris": { x: 10, y: 0, scale: 2 } };
  withDom(storage, (root, replaced) => {
    setAvatarMedia({ type: "image", src: "blob:img-1" });
    heroModule.renderHeroPortrait(SARA);
    const media = root.children[0].children[0];
    assert.equal(media.tagName, "IMG");
    assert.deepEqual(
      { width: media.style.width, height: media.style.height, left: media.style.left, top: media.style.top },
      { width: "200%", height: "200%", left: "60%", top: "50%" },
    );
    assert.equal(replaced(), 1);
    heroModule.renderHeroPortrait(SARA);
    assert.equal(replaced(), 1, "same media and view must not rebuild");
    storage["sara-velaris"] = { x: -20, y: 0, scale: 2 };
    heroModule.renderHeroPortrait(SARA);
    assert.equal(replaced(), 2, "a changed saved view must rebuild");
    assert.equal(root.children[0].children[0].style.left, "30%");
  });
});

test("the caption shows name, class line, origin line and level, and does not catch taps", () => {
  assert.ok(heroModule, "scripts/hero-portrait.js must exist");
  withDom({}, (root, replaced) => {
    setAvatarMedia({ type: "image", src: "blob:img-2" });
    heroModule.renderHeroPortrait(SARA);
    const caption = root.children[1];
    assert.equal(caption.className, "hero-portrait__caption");
    assert.deepEqual(texts(caption), ["Сара", "Монах · Открытая ладонь", "Юань-ти · Преступник", "Уровень 13"]);
    heroModule.renderHeroPortrait({ profile: { ...SARA.profile, level: 14 } });
    assert.equal(replaced(), 2, "a level change must rebuild");
    assert.ok(texts(root.children[1]).includes("Уровень 14"));
  });
});

test("the portrait has no separate edit button: the frame itself is the control", () => {
  assert.ok(heroModule, "scripts/hero-portrait.js must exist");
  withDom({}, (root) => {
    const hasEditTool = () => root.children.some((node) => String(node.className).includes("hero-portrait__tool--edit"));
    setAvatarMedia({ type: "image", src: "blob:img-3" });
    heroModule.renderHeroPortrait(SARA);
    assert.equal(hasEditTool(), false);
    const frame = root.children[0];
    assert.equal(frame.tagName, "BUTTON");
    assert.equal(frame.className, "hero-portrait__frame");
    assert.equal(frame.attributes["aria-label"], "Изменить портрет");
    assert.equal(frame.attributes.title, "Изменить портрет");
    assert.equal(typeof frame.listeners.click, "function");
    setAvatarMedia(null);
    heroModule.renderHeroPortrait(SARA);
    assert.equal(hasEditTool(), false);
    assert.equal(root.children[0].attributes["aria-label"], "Добавить портрет");
    assert.equal(root.children[0].attributes.title, "Добавить портрет");
  });
});

test("the frame shows a camera badge, and an empty frame also shows the Добавить портрет hint", () => {
  assert.ok(heroModule, "scripts/hero-portrait.js must exist");
  withDom({}, (root) => {
    const parts = (frame) => ({
      badge: frame.children.find((node) => node.className === "hero-portrait__badge"),
      hint: frame.children.find((node) => node.className === "hero-portrait__hint"),
    });
    setAvatarMedia({ type: "image", src: "blob:img-5" });
    heroModule.renderHeroPortrait(SARA);
    let { badge, hint } = parts(root.children[0]);
    assert.ok(badge, "badge must exist with media");
    assert.equal(badge.attributes["aria-hidden"], "true");
    assert.match(badge.innerHTML, /<svg class="i i--sm"/);
    assert.equal(hint, undefined, "no hint when a portrait exists");
    assert.equal(root.children[0].children[0].tagName, "IMG");
    setAvatarMedia(null);
    heroModule.renderHeroPortrait(SARA);
    ({ badge, hint } = parts(root.children[0]));
    assert.ok(badge, "badge must exist without media");
    assert.equal(hint.textContent, "Добавить портрет");
    assert.equal(hint.attributes["aria-hidden"], "true");
  });
});

test("hero portrait css: no edit-button rule, 16 px gap, camera badge and visible focus", () => {
  assert.doesNotMatch(css, /hero-portrait__tool--edit/);
  assert.match(css, /\.page\[data-shell="sheet"\] #heroPortrait \{[^}]*margin: 0 auto 16px;/);
  assert.match(css, /\.hero-portrait__badge \{[^}]*pointer-events: none;/);
  assert.match(css, /\.hero-portrait__badge svg\.i \{[^}]*stroke: currentColor;/);
  assert.match(css, /\.hero-portrait__hint \{[^}]*pointer-events: none;/);
  assert.match(css, /\.hero-portrait__frame:focus-visible \{[^}]*outline:/);
});

test("only a video gets a pause button and it toggles playback", () => {
  assert.ok(heroModule, "scripts/hero-portrait.js must exist");
  withDom({}, (root) => {
    const findPause = () => root.children.find((node) => String(node.className).includes("hero-portrait__tool--pause"));
    setAvatarMedia({ type: "image", src: "blob:img-4" });
    heroModule.renderHeroPortrait(SARA);
    assert.equal(findPause(), undefined);

    setAvatarMedia({ type: "video", src: "blob:video-4" });
    heroModule.renderHeroPortrait(SARA);
    const video = root.children[0].children[0];
    const pause = findPause();
    assert.equal(video.tagName, "VIDEO");
    assert.equal(pause.textContent, "Пауза");
    pause.listeners.click();
    assert.equal(video.paused, true);
    assert.equal(pause.textContent, "Играть");
    assert.equal(pause.attributes["aria-pressed"], "true");
    pause.listeners.click();
    assert.equal(video.paused, false);
    assert.equal(pause.textContent, "Пауза");
    assert.equal(pause.attributes["aria-pressed"], "false");
  });
});

test("hero v6 css: 320 px stage, full-width frame, absolute media, caption, tools and four-tile strip", () => {
  assert.match(css, /#heroPortrait \{[^}]*width: min\(100%, 320px\);/);
  assert.match(css, /\.hero-portrait__frame \{[^}]*width: 100%;/);
  assert.match(css, /\.hero-portrait__media \{[^}]*position: absolute;[^}]*transform: translate\(-50%, -50%\);/);
  assert.match(css, /\.hero-portrait__caption \{[^}]*pointer-events: none;/);
  assert.match(css, /\.hero-portrait__tool \{[^}]*min-height: 44px;/);
  assert.match(css, /#profilePanel \.profile-part-summary \.stats\.five \{[^}]*grid-template-columns: repeat\(4, minmax\(0, 1fr\)\);/);
  assert.match(css, /\.stats\.five:not\(\.stats--editing\) \.level-stat-card \{[^}]*display: none;/);
  assert.match(css, /\.stats\.five\.stats--editing \{[^}]*grid-template-columns: repeat\(5, minmax\(0, 1fr\)\);/);
});
