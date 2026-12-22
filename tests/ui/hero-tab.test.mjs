import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { character as aurelia } from "../../data/character.js";
import { sara } from "../../data/sara.js";
import { edvin } from "../../data/edvin.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import * as profileModule from "../../scripts/render/render-profile.js";
import { setAvatarMedia } from "../../scripts/portrait-avatar.js";
import { isSaraUxV12, setSaraUxV12 } from "../../scripts/render/shared/sara-ux-flag.js";

const { renderProfile, resetProfileEditing } = profileModule;
const heroModule = await import("../../scripts/hero-portrait.js").catch(() => null);
const html = fs.readFileSync("index.html", "utf8");
const appSource = fs.readFileSync("scripts/app.js", "utf8");
const css = fs.readFileSync("styles/sara-ux-sheet-tab.css", "utf8");

function renderPart(character, part) {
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
    renderProfile(root, structuredClone(character), getDerivedStats(character), part ? { part } : undefined);
    return root.innerHTML;
  } finally {
    setSaraUxV12(previousV12);
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
}

test("truncateHeroStory keeps short text, cuts at a sentence end, else at a word with an ellipsis", () => {
  const truncateHeroStory = profileModule.truncateHeroStory ?? (() => assert.fail("truncateHeroStory is not exported"));
  assert.equal(truncateHeroStory("  Коротко.  "), "Коротко.");
  assert.equal(truncateHeroStory(""), "");
  assert.equal(truncateHeroStory(null), "");
  const sentence = "Первое предложение достаточно длинное, чтобы пройти порог в шестьдесят знаков. ";
  const long = sentence + "Второе предложение ".repeat(30);
  assert.equal(truncateHeroStory(long, 120), sentence.trim());
  const noStop = "слово ".repeat(80);
  const cut = truncateHeroStory(noStop, 100);
  assert.ok(cut.endsWith("…"));
  assert.ok(cut.length <= 101);
});

test("summary part renders the hero sections and the lore link instead of the old heading and short story", () => {
  for (const character of [aurelia, sara]) {
    const summary = renderPart(character, "summary");
    assert.doesNotMatch(summary, /<h2>Герой<\/h2>/, character.profile.id);
    assert.doesNotMatch(summary, /hero-story/, character.profile.id);
    assert.match(summary, /data-hero-section="lore"/, character.profile.id);
    assert.match(summary, /data-action="open-lore-from-hero"/, character.profile.id);
  }
});

test("a character without a summary still gets the hero sections and no story block", () => {
  assert.equal(String(edvin.profile.summary ?? "").trim(), "");
  const summary = renderPart(edvin, "summary");
  assert.match(summary, /data-hero-section="about"/);
  assert.doesNotMatch(summary, /hero-story/);
});

test("sheet and default parts do not render the story and the default heading stays Профиль", () => {
  for (const character of [aurelia, sara, edvin]) {
    assert.doesNotMatch(renderPart(character, "sheet"), /hero-story/);
    const all = renderPart(character, undefined);
    assert.doesNotMatch(all, /hero-story/);
    assert.match(all, /<h2>Профиль<\/h2>/);
  }
});

test("index.html: hero tab label, portrait slot before profilePanel, lore back button", () => {
  const nav = html.match(/<nav class="tabs card"[\s\S]*?<\/nav>/)?.at(0) ?? "";
  assert.match(nav, /data-tab="profile"[\s\S]*?aria-label="Герой"[\s\S]*?data-tooltip="Герой"[\s\S]*?<span class="tab-btn__label">Герой<\/span>/);
  assert.ok(html.indexOf('id="heroPortrait"') > 0);
  assert.ok(html.indexOf('id="heroPortrait"') < html.indexOf('id="profilePanel"'));
  assert.match(html, /<button type="button" class="btn lore-back-btn" data-action="hero-back" hidden>← Герой<\/button>\s*<div id="lorePanel"><\/div>/);
});

test("app wiring for the story link, the back button and the portrait", () => {
  assert.match(appSource, /action === "open-lore-from-hero"[\s\S]*?activeTabsController\?\.\("lore", true\)/);
  assert.match(appSource, /action === "hero-back"[\s\S]*?activeTabsController\?\.\("profile", true\)/);
  assert.match(appSource, /function handleTabActivation\(tabId\) \{\s*syncLoreBackButton\(tabId\);/);
  assert.match(appSource, /renderPortraitMedia\(state\);\s*bindHeroPortrait\(\);\s*renderHeroPortrait\(state\);/);
});

test("hero portrait css: 3:4 frame, themed border, cover fit", () => {
  assert.match(css, /\.hero-portrait__frame \{[^}]*aspect-ratio: 3 \/ 4;/);
  assert.match(css, /\.hero-portrait__frame \{[^}]*border: 2px solid var\(--sx-accent/);
  assert.match(css, /\.hero-portrait__media \{[^}]*object-fit: cover;/);
});

function makeNode(tag) {
  const node = {
    tagName: tag.toUpperCase(),
    className: "",
    children: [],
    attributes: {},
    listeners: {},
    dataset: {},
    setAttribute(name, value) { this.attributes[name] = value; },
    addEventListener(name, handler) { this.listeners[name] = handler; },
    append(...items) { this.children.push(...items); },
    replaceChildren(...items) { this.children = items; },
    play() { this.played = true; return Promise.resolve(); },
  };
  return node;
}

function withStubDom(run) {
  const previous = globalThis.document;
  const root = makeNode("div");
  let replaced = 0;
  const originalReplace = root.replaceChildren;
  root.replaceChildren = function replaceTracked(...items) { replaced += 1; return originalReplace.apply(this, items); };
  globalThis.document = {
    getElementById: (id) => id === "heroPortrait" ? root : null,
    createElement: (tag) => makeNode(tag),
  };
  try {
    return run(root, () => replaced);
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
}

test("hero portrait renders gif and image as img, video as muted looping video, none as placeholder", () => {
  assert.ok(heroModule, "scripts/hero-portrait.js must exist");
  const { renderHeroPortrait } = heroModule;
  withStubDom((root, replaced) => {
    const state = { profile: { id: "sara-velaris", name: "Ссаэйрра" } };
    setAvatarMedia({ type: "gif", src: "blob:gif-1" });
    renderHeroPortrait(state);
    let media = root.children[0].children[0];
    assert.equal(media.tagName, "IMG");
    assert.equal(media.src, "blob:gif-1");
    assert.equal(root.dataset.mediaKind, "gif");
    assert.equal(replaced(), 1);

    renderHeroPortrait(state);
    assert.equal(replaced(), 1, "same media must not rebuild the node");

    setAvatarMedia({ type: "video", src: "blob:video-1" });
    renderHeroPortrait(state);
    media = root.children[0].children[0];
    assert.equal(media.tagName, "VIDEO");
    assert.equal(media.muted, true);
    assert.equal(media.loop, true);
    assert.equal(media.autoplay, true);
    assert.equal(media.playsInline, true);
    assert.equal(media.played, true);

    setAvatarMedia(null);
    renderHeroPortrait(state);
    const placeholder = root.children[0].children[0];
    assert.equal(root.dataset.mediaKind, "placeholder");
    assert.equal(placeholder.textContent, "С");
    assert.equal(root.children[0].attributes["aria-label"], "Портрет: изменить");
  });
});
