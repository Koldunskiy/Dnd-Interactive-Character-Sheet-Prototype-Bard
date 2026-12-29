import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { character as aurelia } from "../../data/character.js";
import { sara } from "../../data/sara.js";
import { edvin } from "../../data/edvin.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import * as profileModule from "../../scripts/render/render-profile.js";
import { isSaraUxV12, setSaraUxV12 } from "../../scripts/render/shared/sara-ux-flag.js";

const { renderProfile, resetProfileEditing } = profileModule;
const css = fs.readFileSync("styles/sara-ux-sheet-tab.css", "utf8");
const CHARACTERS = [aurelia, edvin, sara];

function withEnvironment(character, run) {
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
    return run();
  } finally {
    resetProfileEditing(character.profile.id);
    profileModule.resetSheetSegments?.();
    setSaraUxV12(previousV12);
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
}

function renderSheet(character, root = { innerHTML: "" }) {
  return withEnvironment(character, () => {
    renderProfile(root, structuredClone(character), getDerivedStats(character), { part: "sheet" });
    return root.innerHTML;
  });
}

const count = (html, pattern) => (html.match(pattern) ?? []).length;

test("the sheet has three section buttons with the abilities section active by default", () => {
  for (const character of CHARACTERS) {
    const id = character.profile.id;
    const html = renderSheet(character);
    assert.equal(count(html, /data-sara-key="sheet-seg"/g), 1, id);
    const order = [...html.matchAll(/data-sheet-seg="([^"]+)"/g)].map((match) => match[1]);
    assert.deepEqual(order, ["abilities", "feats", "misc"], id);
    assert.match(html, /data-sara-key="sheet-main" data-sheet-active="abilities"/, id);
    assert.match(html, /class="sheet-seg__btn is-on" data-sheet-seg="abilities" aria-selected="true"/, id);
    assert.match(html, /data-sheet-seg="feats" aria-selected="false"/, id);
    assert.match(html, /data-sheet-seg="misc" aria-selected="false"/, id);
  }
});

test("the mini header shows name, level, armor class and initiative before the section buttons", () => {
  for (const character of CHARACTERS) {
    const id = character.profile.id;
    const derived = getDerivedStats(character);
    const html = renderSheet(character);
    const mini = html.match(/<div class="sheet-mini"[\s\S]*?<\/div>/)?.[0] ?? "";
    assert.ok(mini, id);
    assert.ok(mini.includes(`Ур. ${character.profile.level}`), id);
    assert.ok(mini.includes(`КД ${derived.armorClass}`), id);
    assert.ok(mini.includes(`Иниц. ${derived.formattedInitiative}`), id);
    assert.ok(html.indexOf('data-sara-key="sheet-mini"') < html.indexOf('data-sara-key="sheet-seg"'), id);
    assert.ok(html.indexOf('data-sara-key="sheet-seg"') < html.indexOf('data-sara-key="sheet-abilities"'), id);
  }
});

test("the chosen section is remembered per hero and invalid values are rejected", () => {
  assert.equal(typeof profileModule.setSheetSegment, "function");
  assert.equal(typeof profileModule.getSheetSegment, "function");
  const id = aurelia.profile.id;
  assert.equal(profileModule.getSheetSegment(id), "abilities");
  assert.equal(profileModule.setSheetSegment(id, "feats"), true);
  assert.equal(profileModule.getSheetSegment(id), "feats");
  assert.equal(profileModule.setSheetSegment(id, "bogus"), false);
  assert.equal(profileModule.getSheetSegment(id), "feats");
  assert.equal(profileModule.getSheetSegment(edvin.profile.id), "abilities");

  const html = withEnvironment(aurelia, () => {
    const root = { innerHTML: "" };
    renderProfile(root, structuredClone(aurelia), getDerivedStats(aurelia), { part: "sheet" });
    return root.innerHTML;
  });
  assert.match(html, /data-sheet-active="feats"/);
  assert.match(html, /class="sheet-seg__btn is-on" data-sheet-seg="feats" aria-selected="true"/);

  profileModule.resetSheetSegments(id);
  assert.equal(profileModule.getSheetSegment(id), "abilities");
});

test("clicking a section button switches the section in place", () => {
  const handlers = {};
  const attrs = {};
  const buttons = ["abilities", "feats", "misc"].map((segment) => ({
    dataset: { sheetSeg: segment },
    classes: new Set(segment === "abilities" ? ["is-on"] : []),
    aria: segment === "abilities" ? "true" : "false",
    classList: { toggle(name, on) { if (on) this.owner.classes.add(name); else this.owner.classes.delete(name); } },
    setAttribute(name, value) { if (name === "aria-selected") this.aria = value; },
  }));
  buttons.forEach((button) => { button.classList.owner = button; });
  const main = { setAttribute(name, value) { attrs[name] = value; } };
  const root = {
    innerHTML: "",
    addEventListener(type, handler) { handlers[type] = handler; },
    contains: () => true,
    querySelector: (selector) => selector === '[data-sara-key="sheet-main"]' ? main : null,
    querySelectorAll: (selector) => selector === "[data-sheet-seg]" ? buttons : [],
  };
  const html = renderSheet(aurelia, root);
  const before = root.innerHTML;
  assert.ok(html);

  withEnvironment(aurelia, () => {
    profileModule.bindSaraV12SkillDisclosure(root, structuredClone(aurelia), getDerivedStats(aurelia));
  });
  assert.equal(typeof handlers.click, "function");

  const misc = buttons[2];
  handlers.click({ target: { closest: (selector) => selector === "[data-sheet-seg]" ? misc : null } });
  assert.equal(profileModule.getSheetSegment(aurelia.profile.id), "misc");
  assert.equal(attrs["data-sheet-active"], "misc");
  assert.equal(misc.classes.has("is-on"), true);
  assert.equal(misc.aria, "true");
  assert.equal(buttons[0].classes.has("is-on"), false);
  assert.equal(buttons[0].aria, "false");
  assert.equal(root.innerHTML, before);

  handlers.click({ target: { closest: () => null } });
  assert.equal(profileModule.getSheetSegment(aurelia.profile.id), "misc");
  handlers.click({ target: { closest: () => ({ dataset: { sheetSeg: "bogus" } }) } });
  assert.equal(profileModule.getSheetSegment(aurelia.profile.id), "misc");
});

test("section and mini header css", () => {
  assert.match(css, /\.sheet-seg \{[^}]*display: grid;/);
  assert.match(css, /\.sheet-seg__btn\.is-on \{[^}]*font-weight: 700;/);
  assert.match(css, /\.sheet-mini \{[^}]*display: none;/);
  assert.match(css, /@media \(max-width: 899px\) \{[\s\S]*?\.sheet-mini \{[^}]*position: sticky;/);
  assert.match(css, /\[data-sheet-active="abilities"\] \[data-sara-key="profile-class-features"\]/);
  assert.match(css, /\[data-sheet-active="abilities"\] > h2/);
  assert.match(css, /\[data-sheet-active="feats"\] \[data-sara-key="sheet-abilities"\]/);
  assert.match(css, /\[data-sheet-active="feats"\] \[data-sara-key="profile-race"\]/);
  assert.match(css, /\[data-sheet-active="misc"\] \[data-sara-key="profile-class-features"\]/);
  assert.match(css, /\[data-sheet-active="misc"\] \[data-sara-key="ability-planner"\]/);
});
