import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { character as aurelia } from "../../data/character.js";
import { sara } from "../../data/sara.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import { renderProfile, resetProfileEditing } from "../../scripts/render/render-profile.js";
import { toggleProfileEditing } from "../../scripts/render/render-profile.js";
import { renderInventoryMarkup } from "../../scripts/render/render-inventory.js";
import { renderSaraLoreMarkup } from "../../scripts/render/render-lore.js";
import { renderBattleConsole } from "../../scripts/render/render-battle-console.js";
import { getSaraHudModel, renderSaraHud } from "../../scripts/render/sara-hud.js";
import {
  isSaraUxV12,
  setSaraUxV12,
} from "../../scripts/render/shared/sara-ux-flag.js";
import * as tech from "../../scripts/render/render-techniques.js";
import { usesSheetShell } from "../../scripts/characters.js";
import { normalizeNames } from "../helpers/snapshot.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const snapshotRoot = here;

function renderProfileSnapshot(character, shell) {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const previousV12 = isSaraUxV12();
  setSaraUxV12(shell === "sheet" && usesSheetShell(character.profile.id, "sheet"));
  globalThis.document = {
    activeElement: null,
    querySelectorAll: () => [],
    querySelector: (selector) => selector === ".page"
      ? { dataset: { characterId: character.profile.id } }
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
    resetProfileEditing(character.profile.id);
    const root = { innerHTML: "" };
    renderProfile(root, structuredClone(character), getDerivedStats(character));
    return root.innerHTML;
  } finally {
    setSaraUxV12(previousV12);
    assert.equal(isSaraUxV12(), previousV12);
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
}

function checkSnapshot(character, directory, renameMap, shell) {
  const snapshotPath = path.join(snapshotRoot, directory, "profile.html");
  const html = normalizeNames(renderProfileSnapshot(character, shell), renameMap);
  if (shell === "sheet") {
    assert.match(html, /data-sara-skills-content|aurelia-profile-shell/);
  } else {
    assert.doesNotMatch(html, /data-sara-skills-content|aurelia-profile-shell/);
  }
  if (process.env.UPDATE_SNAPSHOTS === "1") {
    fs.mkdirSync(path.dirname(snapshotPath), { recursive: true });
    fs.writeFileSync(snapshotPath, html, "utf8");
  }
  assert.ok(fs.existsSync(snapshotPath), `missing snapshot: ${snapshotPath}`);
  assert.equal(
    html,
    fs.readFileSync(snapshotPath, "utf8").replace(/\r\n/g, "\n"),
    `snapshot mismatch: ${snapshotPath}`,
  );
}

function checkHtmlSnapshot(relativePath, html, renameMap) {
  const snapshotPath = path.join(snapshotRoot, relativePath);
  const normalized = normalizeNames(html, renameMap);
  if (process.env.UPDATE_SNAPSHOTS === "1") {
    fs.mkdirSync(path.dirname(snapshotPath), { recursive: true });
    fs.writeFileSync(snapshotPath, normalized, "utf8");
  }
  assert.ok(fs.existsSync(snapshotPath), `missing snapshot: ${snapshotPath}`);
  assert.equal(
    normalized,
    fs.readFileSync(snapshotPath, "utf8").replace(/\r\n/g, "\n"),
    `snapshot mismatch: ${snapshotPath}`,
  );
}

function renderTechniquesSnapshot(character) {
  const previousDocument = globalThis.document;
  const panel = {
    innerHTML: "",
    dataset: {},
    addEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    replaceChildren() {},
  };
  globalThis.document = {
    getElementById(id) { return id === "techniquesPanel" ? panel : null; },
    querySelector() { return null; },
  };
  try {
    tech.renderTechniquesPanel(structuredClone(character));
    return panel.innerHTML;
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
}

test("character profile snapshots: Sara sheet", () => {
  checkSnapshot(sara, "sara", {
    "Ссаэйрра «Сара» Веларис": "Character One",
    "Сара Веларис": "Character One",
  }, "sheet");
});

test("character profile snapshots: Aurelia legacy fixture", () => {
  const legacyFixture = structuredClone(aurelia);
  legacyFixture.profile.id = "aurelia-legacy-fixture";
  checkSnapshot(legacyFixture, "aurelia", {
    "Аурелия": "Character Two",
  }, "legacy");
});

test("character profile snapshots: Aurelia sheet", () => {
  checkSnapshot(aurelia, "aurelia-sheet", {
    "Аурелия": "Character Two",
  }, "sheet");
});

test("Sara profile editing snapshot", () => {
  setProfileEditingForSnapshot("sara-velaris");
  setSaraUxV12(true);
  const character = structuredClone(sara);
  character.ui = { ...(character.ui ?? {}), abilitiesEditable: true };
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
    const root = { innerHTML: "" };
    renderProfile(root, character, getDerivedStats(character));
    checkHtmlSnapshot("sara/profile.editing.html", root.innerHTML, {
      "Ссаэйрра «Сара» Веларис": "Character One",
      "Сара Веларис": "Character One",
    });
  } finally {
    setSaraUxV12(false);
    resetProfileEditing("sara-velaris");
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

function setProfileEditingForSnapshot(characterId) {
  resetProfileEditing(characterId);
  toggleProfileEditing(characterId);
}

test("Sara shell tab snapshots", () => {
  const renameMap = { "Ссаэйрра «Сара» Веларис": "Character One", "Сара Веларис": "Character One" };
  const character = structuredClone(sara);

  checkHtmlSnapshot(
    "sara/melee-console.normal.html",
    renderBattleConsole(character, { panel: "home", initiativeDraft: { rawD20: "", battleId: null } }),
    renameMap,
  );
  checkHtmlSnapshot(
    "sara/techniques.normal.html",
    renderTechniquesSnapshot(character),
    renameMap,
  );
  const techniqueEditing = structuredClone(character);
  techniqueEditing.profile.level = 13;
  techniqueEditing.monk.processedLevel = 12;
  techniqueEditing.monk.replacementEntitlements = [];
  techniqueEditing.ui = {
    ...(techniqueEditing.ui ?? {}),
    techniques: { ...(techniqueEditing.ui?.techniques ?? {}), mode: "prepare" },
  };
  checkHtmlSnapshot(
    "sara/techniques.editing.html",
    renderTechniquesSnapshot(techniqueEditing),
    renameMap,
  );
  checkHtmlSnapshot(
    "sara/inventory.normal.html",
    renderInventoryMarkup(character),
    renameMap,
  );
  const lore = character.lore ?? {};
  checkHtmlSnapshot(
    "sara/lore.normal.html",
    lore.biography
      ? renderSaraLoreMarkup(lore.biography).markup
      : "",
    renameMap,
  );

  const derived = getDerivedStats(character);
  checkHtmlSnapshot(
    "sara/header-hud.normal.html",
    renderSaraHud(getSaraHudModel(character, derived), {
      presentation: "header",
      section: "all",
      quickActionsMarkup: "",
    }),
    renameMap,
  );
});

test("Aurelia legacy head snapshot control", () => {
  const derived = getDerivedStats(aurelia);
  checkHtmlSnapshot(
    "aurelia/head.html",
    renderSaraHud(getSaraHudModel(aurelia, derived), {
      presentation: "header",
      section: "all",
    }),
    { "Аурелия": "Character Two" },
  );
});
