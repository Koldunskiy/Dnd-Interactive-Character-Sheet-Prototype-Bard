import test from "node:test";
import assert from "node:assert/strict";

import { character as aurelia } from "../../data/character.js";
import { sara } from "../../data/sara.js";
import { usesSheetShell } from "../../scripts/characters.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import { getSheetHudModel, renderSaraHud } from "../../scripts/render/sara-hud.js";
import { renderProfile, resetProfileEditing } from "../../scripts/render/render-profile.js";
import {
  applySaraUxV12,
  setSaraUxV12,
} from "../../scripts/render/shared/sara-ux-flag.js";

test("UX-R6 Aurelia preview flip enables sheet shell", () => {
  assert.equal(usesSheetShell("aurelia", "sheet"), true);
  assert.equal(usesSheetShell("aurelia", "legacy"), false);
  assert.equal(usesSheetShell("sara-velaris", "sheet"), true);

  setSaraUxV12(false);
  const legacy = { innerHTML: "", dataset: {}, querySelector: () => null };
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  globalThis.document = {
    activeElement: null,
    querySelectorAll: () => [],
    querySelector: () => null,
  };
  globalThis.window = {
    matchMedia: () => ({ matches: true, addEventListener() {}, addListener() {} }),
  };
  try {
    const fixture = structuredClone(aurelia);
    fixture.profile.id = "aurelia-legacy-fixture";
    resetProfileEditing(fixture.profile.id);
    renderProfile(legacy, fixture, getDerivedStats(fixture));
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
  assert.doesNotMatch(legacy.innerHTML, /aurelia-profile-shell|Пассивные чувства/);
});

test("UX-R6 explicit Aurelia shell renders bard resources without profile summary", () => {
  setSaraUxV12(true);
  const derived = getDerivedStats(aurelia);
  const model = getSheetHudModel(aurelia, derived);
  const hud = renderSaraHud(model, { presentation: "header" });
  assert.match(hud, /Вдохновение барда<\/span><strong>5 \/ 5/);
  const slots = model.spellSlots.reduce((sum, slot) => sum + slot.available, 0);
  assert.equal(slots, 16);
  assert.match(hud, /ХП/);

  const root = { innerHTML: "", dataset: {}, querySelector: () => null };
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  globalThis.document = {
    activeElement: null,
    querySelectorAll: () => [],
    querySelector: () => null,
  };
  globalThis.window = {
    matchMedia: () => ({ matches: true, addEventListener() {}, addListener() {} }),
  };
  try {
    resetProfileEditing("aurelia");
    renderProfile(root, structuredClone(aurelia), derived);
  } finally {
    setSaraUxV12(false);
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
  assert.match(root.innerHTML, /aurelia-profile-shell/);
  assert.match(root.innerHTML, /Пассивные чувства|Восприятие/);
  assert.doesNotMatch(root.innerHTML, /Сводка персонажа/);
});

test("UX-R6 shell follows the registry and the sheet screen, not the flag", () => {
  setSaraUxV12(false);
  const body = { classList: { toggle() {} } };
  const page = { dataset: { screen: "sheet", characterId: "aurelia" }, style: {} };
  assert.equal(applySaraUxV12({ page, body }), true);
  assert.equal(setSaraUxV12(false), false);
  assert.equal(applySaraUxV12({
    page: { dataset: { screen: "characters", characterId: "aurelia" }, style: {} },
    body,
  }), false);
  assert.equal(setSaraUxV12(true), true);
  assert.equal(setSaraUxV12(false), false);
  assert.equal(applySaraUxV12({
    page: { dataset: { screen: "sheet", characterId: "aurelia" }, style: {} },
    body,
    enabled: true,
  }), true);
  setSaraUxV12(false);
});
