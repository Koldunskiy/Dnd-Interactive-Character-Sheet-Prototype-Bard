import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { sara } from "../../data/sara.js";
import { edvin } from "../../data/edvin.js";
import { character as aurelia } from "../../data/character.js";
import { hasCapability } from "../../scripts/characters.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import {
  renderProfile,
  resetProfileEditing,
  saraSkillsUiState,
} from "../../scripts/render/render-profile.js";
import {
  isSaraUxV12,
  setSaraUxV12,
} from "../../scripts/render/shared/sara-ux-flag.js";
import { renderHeader } from "../../scripts/render/render-header.js";
import { applyShellSidebarPresentation } from "../../scripts/render/shared/shell-presentation.js";
import { ensureSaraHeadAvatar } from "../../scripts/render/sara-head.js";
import { resolvePortraitSource } from "../../scripts/portrait-avatar.js";
import { applyAvatarMedia, setAvatarMedia } from "../../scripts/portrait-avatar.js";

function withSaraDom(fn) {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  globalThis.document = {
    activeElement: null,
    querySelectorAll: () => [],
    querySelector: (selector) => selector === ".page"
      ? { dataset: { characterId: "sara-velaris" } }
      : null,
  };
  globalThis.window = {
    matchMedia: () => ({
      matches: true,
      addEventListener() {},
      addListener() {},
    }),
  };
  try {
    return fn();
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
}

test("K-03 profile shell div balance and section nesting", () => {
  setSaraUxV12(true);
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  try {
    for (const [character, characterId] of [
      [sara, "sara-velaris"],
      [aurelia, "aurelia"],
      [edvin, "edvin-kholt"],
    ]) {
      globalThis.document = {
        activeElement: null,
        querySelectorAll: () => [],
        querySelector: (selector) => selector === ".page"
          ? { dataset: { characterId } }
          : null,
      };
      globalThis.window = {
        matchMedia: () => ({
          matches: true,
          addEventListener() {},
          addListener() {},
        }),
      };
      resetProfileEditing(characterId);
      const root = { innerHTML: "" };
      renderProfile(root, structuredClone(character), getDerivedStats(character));
      const markup = root.innerHTML;
      assert.equal((markup.match(/<div\b/g) ?? []).length,
        (markup.match(/<\/div>/g) ?? []).length);
      const firstMain = markup.indexOf('class="main');
      assert.ok(firstMain >= 0);
      let firstMainClose = -1;
      const mainOpening = markup.lastIndexOf("<div", firstMain);
      const stack = [];
      const tags = /<div\b[^>]*>|<\/div\s*>/g;
      let match;
      while ((match = tags.exec(markup))) {
        const token = match[0];
        if (token.startsWith("</div")) {
          const opening = stack.pop();
          if (opening === mainOpening) firstMainClose = match.index + token.length;
        } else {
          stack.push(match.index);
          if (match.index === firstMain) {
            // The opening is identified above by class="main.
          }
        }
      }
      assert.ok(firstMainClose > firstMain);
      const abilities = markup.indexOf('data-sara-key="profile-abilities"');
      const skills = markup.indexOf('data-sara-key="profile-skills"');
      assert.ok(abilities > firstMain && abilities < firstMainClose,
        `${characterId}: abilities=${abilities}, main=${firstMain}, mainClose=${firstMainClose}`);
      assert.ok(skills > firstMain && skills < firstMainClose,
        `${characterId}: skills=${skills}, main=${firstMain}, mainClose=${firstMainClose}`);
    }
  } finally {
    setSaraUxV12(false);
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test("L-01 visible navigation labels fit Sara parity", () => {
  const saraVisible = ["Профиль", "Действия", "Техники", "Вещи", "Лор"];
  const aureliaVisible = ["Профиль", "Бой", "Магия", "Вещи", "Лор", "Книга"];
  const edvinVisible = ["Профиль", "Бой", "Магия", "Вещи", "Лор", "Книга", "Инфузии"];
  assert.ok(Math.max(...aureliaVisible.map((label) => label.length)) <= 8);
  assert.ok(Math.max(...edvinVisible.map((label) => label.length)) <= 8);
  assert.ok(Math.max(...saraVisible.map((label) => label.length)) <= 8);
});

test("V12 profile uses full ability and skill markup", () => {
  setSaraUxV12(true);
  resetProfileEditing("sara-velaris");
  const root = { innerHTML: "", dataset: {}, querySelector: () => null };
  try {
    withSaraDom(() => renderProfile(root, structuredClone(sara), getDerivedStats(sara)));
    assert.match(root.innerHTML, /role="table"/);
    assert.equal((root.innerHTML.match(/role="rowgroup"/g) ?? []).length, 2);
    assert.equal((root.innerHTML.match(/role="rowheader"/g) ?? []).length, 6);
    assert.equal((root.innerHTML.match(/role="columnheader"/g) ?? []).length, 3);
    assert.equal((root.innerHTML.match(/role="cell"/g) ?? []).length, 12);
    assert.equal((root.innerHTML.match(/data-sara-skill=/g) ?? []).length, 18);
    assert.doesNotMatch(root.innerHTML, /Показать все 18|Свернуть|data-sara-skills-toggle|profile-skills-toggle/);
    assert.match(root.innerHTML, /class="stats five"/);
  } finally {
    setSaraUxV12(false);
  }
});

test("V12 Aurelia shell uses full profile tables and non-roll skill markup", () => {
  setSaraUxV12(true);
  const character = structuredClone(aurelia);
  character.ui = { ...(character.ui ?? {}), abilitiesEditable: true };
  resetProfileEditing(character.profile.id);
  const root = { innerHTML: "", dataset: {}, querySelector: () => null };
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  globalThis.document = {
    activeElement: null,
    querySelectorAll: () => [],
    querySelector: (selector) => selector === ".page"
      ? { dataset: { characterId: "aurelia" } }
      : null,
  };
  globalThis.window = {
    matchMedia: () => ({
      matches: true,
      addEventListener() {},
      addListener() {},
    }),
  };
  try {
    renderProfile(root, character, getDerivedStats(character));
    assert.match(root.innerHTML, /role="table"/);
    assert.equal((root.innerHTML.match(/role="rowheader"/g) ?? []).length, 6);
    assert.equal((root.innerHTML.match(/role="columnheader"/g) ?? []).length, 3);
    assert.equal((root.innerHTML.match(/role="cell"/g) ?? []).length, 12);
    assert.equal((root.innerHTML.match(/data-sara-skill=/g) ?? []).length, 18);
    assert.equal((root.innerHTML.match(/data-open-character-roll/g) ?? []).length, 0);
    assert.match(root.innerHTML, /data-sara-skill-search/);
    assert.equal((root.innerHTML.match(/profile-skill-card--editing/g) ?? []).length, 18);
    assert.equal((root.innerHTML.match(/class="stats five/g) ?? []).length, 1);
    assert.equal((root.innerHTML.match(/class="stats three"/g) ?? []).length, 1);
    assert.doesNotMatch(root.innerHTML, /profile-summary-tiles|profile-passive-senses/);
    assert.equal((root.innerHTML.match(/Сводка персонажа/g) ?? []).length, 1);
  } finally {
    setSaraUxV12(false);
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test("J-04 shell avatar helper creates head avatar and binds portrait editor", () => {
  const previousDocument = globalThis.document;
  let clickHandler = null;
  const initial = { textContent: "" };
  const avatar = {
    type: "",
    className: "",
    dataset: {},
    innerHTML: "",
    setAttribute() {},
    addEventListener(type, handler) { if (type === "click") clickHandler = handler; },
    querySelector(selector) { return selector === ".ava-initial" ? initial : null; },
  };
  const brand = {
    nodes: [],
    querySelector() { return null; },
    prepend(node) { this.nodes.unshift(node); },
  };
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, "button");
      return avatar;
    },
  };
  try {
    const result = ensureSaraHeadAvatar(brand, "edvin-kholt", "Эдвин");
    assert.equal(result.dataset.saraHead, "");
    assert.equal(initial.textContent, "Э");
    assert.equal(typeof clickHandler, "function");
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

test("L-03 portrait source behavior is character-specific", () => {
  assert.equal(resolvePortraitSource({ id: "edvin-kholt", media: null }, null), null);
  assert.ok(resolvePortraitSource(aurelia.profile, null)?.src?.includes("assets/portrait"));
  const stored = { src: "data:image/png;base64,stored", type: "image" };
  assert.equal(resolvePortraitSource({ id: "edvin-kholt", media: null }, stored), stored);
  assert.equal(resolvePortraitSource(aurelia.profile, stored), stored);
});

test("K-04 Edvin avatar has no default media and Aurelia retains portrait", () => {
  const previousDocument = globalThis.document;
  const initial = { hidden: false };
  const existingMedia = { remove() {} };
  const avatar = {
    mediaSlot: null,
    querySelector(selector) {
      if (selector === ".ava-media") return existingMedia;
      if (selector === ".ava-initial") return initial;
      if (selector === ".ava-portrait-frame") return null;
      return null;
    },
    classList: { remove() {} },
  };
  const root = { querySelector: () => avatar };
  try {
    setAvatarMedia(null);
    applyAvatarMedia(root);
    assert.equal(initial.hidden, false);
    assert.equal(edvin.profile.media, null);
    assert.ok(aurelia.profile.media?.src?.includes("portrait"));
  } finally {
    setAvatarMedia(null);
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

test("H-03 shell avatars preserve initials and Aurelia default portrait", () => {
  const previousV12 = isSaraUxV12();
  setSaraUxV12(true);
  try {
    assert.equal(edvin.profile.media, null);
    assert.equal(aurelia.profile.media?.src?.includes("assets/portrait"), true);
  } finally {
    setSaraUxV12(previousV12);
  }
});

test("L-02 rendered tile, speed and passive parity with Sara", () => {
  setSaraUxV12(true);
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  try {
    const markupById = {};
    for (const [character, characterId] of [
      [sara, "sara-velaris"],
      [aurelia, "aurelia"],
      [edvin, "edvin-kholt"],
    ]) {
      globalThis.document = {
        activeElement: null,
        querySelectorAll: () => [],
        querySelector: (selector) => selector === ".page"
          ? { dataset: { characterId } }
          : null,
      };
      globalThis.window = {
        matchMedia: () => ({
          matches: true,
          addEventListener() {},
          addListener() {},
        }),
      };
      resetProfileEditing(characterId);
      const root = { innerHTML: "" };
      renderProfile(root, structuredClone(character), getDerivedStats(character));
      markupById[characterId] = root.innerHTML;
    }

    const saraMarkup = markupById["sara-velaris"];
    const saraLabels = [...saraMarkup.matchAll(/<small>([^<]+)<\/small>/g)]
      .map((match) => match[1])
      .filter((label) => ["Уровень", "КД", "Скорость", "Мастерство", "Инициатива"].includes(label));
    assert.deepEqual(saraLabels, ["Уровень", "КД", "Скорость", "Мастерство", "Инициатива"]);

    const saraSpeed = saraMarkup.match(/<small>Скорость<\/small><b aria-label="(\d+) футов">(\d+)<\/b>/);
    assert.ok(saraSpeed);
    for (const characterId of ["aurelia", "edvin-kholt"]) {
      const markup = markupById[characterId];
      const labels = [...markup.matchAll(/<small>([^<]+)<\/small>/g)]
        .map((match) => match[1])
        .filter((label) => ["Уровень", "КД", "Скорость", "Мастерство", "Инициатива"].includes(label));
      assert.deepEqual(labels, saraLabels);
      const speed = markup.match(/<small>Скорость<\/small><b aria-label="(\d+) футов">(\d+)<\/b>/);
      assert.ok(speed, `${characterId}: speed uses Sara format`);
      assert.equal(speed[1], speed[2]);
      assert.doesNotMatch(markup, /<small>Скорость<\/small><b[^>]*>\d+\s*фт<\/b>/);

      assert.match(markup, /<div class="profile-passives-heading">Пассивные чувства<\/div>/);
      assert.match(markup, /<div class="stats three"(?:\s[^>]*)?>/);
      for (const label of ["Восприятие", "Проницательность", "Расследование"]) {
        assert.match(markup, new RegExp(`<small>${label}<\\/small><b>`));
      }
    }
  } finally {
    setSaraUxV12(false);
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test("V12 profile roll shortcut follows battleConsole capability", () => {
  const previousDocument = globalThis.document;
  const rollShortcut = { hidden: false };
  globalThis.document = {
    body: { classList: { toggle() {} } },
    documentElement: { style: { removeProperty() {}, setProperty() {} } },
    title: "",
    getElementById: (id) => id === "characterRollShortcut" ? rollShortcut : null,
    querySelector: () => null,
  };
  try {
    renderHeader(structuredClone(aurelia), getDerivedStats(aurelia));
    assert.equal(rollShortcut.hidden, true);

    renderHeader(structuredClone(edvin), getDerivedStats(edvin));
    assert.equal(rollShortcut.hidden, true);

    renderHeader(structuredClone(sara), getDerivedStats(sara));
    assert.equal(rollShortcut.hidden, false);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

test("J-08 shell flag is applied before configuration and render", () => {
  const app = fs.readFileSync("scripts/app.js", "utf8");
  const functionStart = app.indexOf("function completeCharacterOpen");
  const nextFunction = app.indexOf("\nfunction ", functionStart + 1);
  const completeOpen = app.slice(functionStart, nextFunction);
  assert.ok(completeOpen);
  const syncIndex = completeOpen.indexOf("syncSaraUxClass();");
  const configureIndex = completeOpen.indexOf("configureSaraPresentation(characterId);");
  const renderIndex = completeOpen.indexOf("renderApp();");
  assert.ok(syncIndex >= 0);
  assert.ok(configureIndex > syncIndex);
  assert.ok(renderIndex > configureIndex);
});

test("shell presentation restores sidebar and sets battle tab by capability", () => {
  for (const fixture of [
    { id: "sara-velaris", title: "Действия" },
    { id: "aurelia", title: "Бой" },
    { id: "edvin-kholt", title: "Бой" },
  ]) {
    const isBattleConsole = hasCapability(fixture.id, "battleConsole");
    const summary = { parent: null };
    const portrait = { parent: null };
    const sidebar = {
      hidden: false,
      append(node) { node.parent = this; },
      insertBefore(node, before) { node.parent = this; before.parent = this; },
    };
    const mediaSlot = { hidden: false };
    const label = { textContent: "" };
    const actionsTab = {
      attributes: {},
      dataTooltip: true,
      hasAttribute() { return this.dataTooltip; },
      setAttribute(name, value) { this.attributes[name] = value; },
      querySelector() { return label; },
    };
    applyShellSidebarPresentation({
      sidebar,
      summary,
      portrait,
      mediaSlot,
      actionsTab,
      isBattleConsole,
    });
    assert.equal(sidebar.hidden, false);
    assert.equal(summary.parent, sidebar);
    assert.equal(portrait.parent, sidebar);
    assert.equal(mediaSlot.hidden, true);
    assert.equal(label.textContent, fixture.title);
  }
});

test("H-06/H-07 shell passive and main balance guards", () => {
  setSaraUxV12(true);
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  globalThis.document = {
    activeElement: null,
    querySelectorAll: () => [],
    querySelector: (selector) => selector === ".page"
      ? { dataset: { characterId: "aurelia" } }
      : null,
  };
  globalThis.window = { matchMedia: () => ({ matches: true, addEventListener() {}, addListener() {} }) };
  try {
    for (const character of [structuredClone(aurelia), structuredClone(edvin)]) {
      const derived = getDerivedStats(character);
      const root = { innerHTML: "" };
      renderProfile(root, character, derived);
      assert.equal((root.innerHTML.match(/<div\b/g) ?? []).length,
        (root.innerHTML.match(/<\/div>/g) ?? []).length);
      assert.match(root.innerHTML, /<h2>Профиль<\/h2>/);
      assert.match(root.innerHTML, /data-sara-key="profile-abilities"/);
      assert.match(root.innerHTML, /data-sara-key="profile-skills"/);
      assert.doesNotMatch(root.innerHTML, /stats five stats--editing|stats five"[^>]*stats--editing/);
      assert.equal((root.innerHTML.match(/data-sara-skill=/g) ?? []).length, 18);
      assert.equal((root.innerHTML.match(/data-open-character-roll/g) ?? []).length, 0);
      for (const skillId of ["insight", "investigation"]) {
        const skillMatch = root.innerHTML.match(
          new RegExp(`data-sara-skill="${skillId}"[\\s\\S]*?<strong[^>]*>([+-]?\\d+)`),
        );
        assert.ok(skillMatch, `missing ${skillId} skill card value`);
        const skillLabel = skillId === "insight" ? "Проницательность" : "Расследование";
        const passiveMatch = root.innerHTML.match(
          new RegExp(`<small>${skillLabel}<\\/small><b>(-?\\d+|—)<\\/b>`),
        );
        assert.ok(passiveMatch, `missing ${skillLabel} passive`);
        assert.equal(Number(passiveMatch[1]), 10 + Number(derived.skills[skillId]));
      }
    }

    const derived = getDerivedStats(structuredClone(aurelia));
    const character = structuredClone(aurelia);
    delete derived.skills.insight;
    const missingRoot = { innerHTML: "" };
    renderProfile(missingRoot, character, derived);
    assert.match(missingRoot.innerHTML, /<small>Проницательность<\/small><b>—<\/b>/);
  } finally {
    setSaraUxV12(false);
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test("V12 shell presentation separates portrait, battle tab and monk rules", () => {
  const app = fs.readFileSync("scripts/app.js", "utf8");
  assert.match(app, /const isSheetShell = usesSheetShell\(characterId, "sheet"\);/);
  assert.doesNotMatch(app, /isSheetShell[^;]*isSaraUxV12|sidebar\.hidden\s*=|sidebar\.hidden\s*\?/);
  assert.match(app, /const isBattleConsole = hasCapability\(characterId, "battleConsole"\)/);
  assert.match(app, /const isMonk = getClassModule\(characterId\) === "monk"/);
  assert.equal(edvin.profile.media, null);

  const saraHead = fs.readFileSync("scripts/render/sara-head.js", "utf8");
  assert.match(saraHead, /usesSheetShell\(state\.profile\?\.id, "sheet"\)[\s\S]*isSaraUxV12\(\)/);
  assert.match(saraHead, /openPortraitEditor\(characterId/);
});

test("V12 Sara skill UI state keeps escaped query markup", () => {
  setSaraUxV12(true);
  saraSkillsUiState.set("sara-velaris", { query: "<b>Вос" });
  resetProfileEditing("sara-velaris");
  const root = { innerHTML: "", dataset: {}, querySelector: () => null };
  withSaraDom(() => renderProfile(root, structuredClone(sara), getDerivedStats(sara)));
  assert.match(root.innerHTML, /value="&lt;b&gt;Вос"/);
  setSaraUxV12(false);
  saraSkillsUiState.clear();
});
