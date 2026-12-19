import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { edvin } from "../../data/edvin.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import { renderProfile, resetProfileEditing } from "../../scripts/render/render-profile.js";
import { getSheetHudModel, renderSaraHud } from "../../scripts/render/sara-hud.js";
import {
  renderArmorClassBreakdown,
  renderInfusionsPanel,
} from "../../scripts/render/render-infusions.js";
import { isSaraUxV12, setSaraUxV12 } from "../../scripts/render/shared/sara-ux-flag.js";
import { usesSheetShell } from "../../scripts/characters.js";
import { getClassResources } from "../../scripts/classes/registry.js";
import { findBlocks } from "../helpers/css-blocks.mjs";

function renderEdvinProfileMarkup(character, derived) {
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
    matchMedia: () => ({
      matches: true,
      addEventListener() {},
      addListener() {},
    }),
  };
  try {
    resetProfileEditing(character.profile.id);
    const root = { innerHTML: "" };
    renderProfile(root, structuredClone(character), derived);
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

test("Edvin profile, header and infusions UI snapshots", async () => {
  assert.equal(usesSheetShell("edvin-kholt", "sheet"), true);
  const expected = JSON.parse(await readFile(new URL("./edvin/sheet.json", import.meta.url), "utf8"));
  const character = structuredClone(edvin);
  const derived = getDerivedStats(character);
  const profileMarkup = renderEdvinProfileMarkup(character, derived);
  assert.match(profileMarkup, /role="table"/);
  assert.equal((profileMarkup.match(/role="rowheader"/g) ?? []).length, 6);
  assert.equal((profileMarkup.match(/role="columnheader"/g) ?? []).length, 3);
  assert.equal((profileMarkup.match(/role="cell"/g) ?? []).length, 12);
  assert.equal((profileMarkup.match(/data-sara-skill=/g) ?? []).length, 18);
  assert.equal((profileMarkup.match(/data-open-character-roll/g) ?? []).length, 0);
  assert.match(profileMarkup, /class="stats five/);
  assert.doesNotMatch(profileMarkup, /Ци|Отработано/);
  assert.match(profileMarkup, /Подготовленные заклинания/);
  assert.match(profileMarkup, /8<\/strong> из <strong>11<\/strong> подготовлено; свободно <strong>3/);
  assert.equal(
    derived.acSources.reduce((sum, source) => sum + source.value, 0),
    derived.armorClass,
  );
  const acMarkup = renderArmorClassBreakdown(character, derived);
  const sources = [...acMarkup.matchAll(/<li data-ac-model="([^"]+)"><span>(.*?)<\/span><strong>[+]?(-?\d+)<\/strong><\/li>/g)]
    .map(([, model, name, value]) => [name, Number(value), model]);
  const profileSnapshot = {
    name: character.profile.name,
    className: profileMarkup.includes(character.profile.className) ? character.profile.className : null,
    armorClass: derived.armorClass,
    armorSources: sources,
    portraitInitial: character.profile.media === null
      ? character.profile.name.trim().charAt(0).toLocaleUpperCase("ru-RU")
      : null,
  };
  assert.deepEqual(profileSnapshot, expected.profile);

  const headerMarkup = renderSaraHud(getSheetHudModel(character, derived), { presentation: "header" });
  const headerSnapshot = {
    hp: headerMarkup.match(/ХП<\/span><strong>(.*?)<\/strong>/)?.[1] ?? null,
    slots: headerMarkup.match(/Ячейки заклинаний<\/span><strong>(.*?)<\/strong>/)?.[1] ?? null,
    flashOfGenius: headerMarkup.match(/Вспышка гениальности<\/span><strong>(.*?)<\/strong>/)?.[1] ?? null,
    defensiveField: headerMarkup.match(/Защитное поле<\/span><strong>(.*?)<\/strong>/)?.[1] ?? null,
  };
  assert.deepEqual(headerSnapshot, expected.header);

  const infusionMarkup = renderInfusionsPanel(character);
  const summary = [...infusionMarkup.matchAll(/<article class="artificer-infusions__tile"><span>(.*?)<\/span><strong>(.*?)<\/strong><\/article>/g)]
    .map(([, label, value]) => `${label} ${value}`);
  const cards = [...infusionMarkup.matchAll(/<article class="artificer-infusion"[^>]*>([\s\S]*?)<\/article>/g)]
    .map(([, card]) => [
      card.match(/<h3>(.*?)<\/h3>/)?.[1] ?? null,
      card.match(/Инфузия:<\/strong> (.*?)<\/p>/)?.[1] ?? null,
      card.match(/Настройка:<\/strong> (.*?)<\/p>/)?.[1] ?? null,
      card.match(/Статус:<\/strong> (.*?)<\/p>/)?.[1] ?? null,
    ]);
  assert.doesNotMatch(infusionMarkup, /artificer-infusions__resources/);
  const resourceValues = getClassResources("artificer", character, derived)
    .map((resource) => `${resource.current} / ${resource.max}`);
  const v12Css = await readFile(new URL("../../styles/sara-ux-v12.css", import.meta.url), "utf8");
  const prefix = "body.sara-ux.sara-ux.sara-ux.sx-v11.sx-v12 ";
  const resourceButtons = findBlocks(v12Css, [".artificer-resource__controls button"], prefix);
  const resourceControls = findBlocks(v12Css, [".artificer-resource__controls"], prefix);
  assert.equal(resourceButtons.length, 1);
  assert.match(resourceButtons[0].body, /min-width:\s*44px/);
  assert.match(resourceButtons[0].body, /min-height:\s*44px/);
  assert.equal(resourceControls.length, 1);
  assert.match(resourceControls[0].body, /grid-template-columns:\s*44px/);
  const has44pxControls = true;
  const infusionSnapshot = {
    summary,
    cards,
    resourceValues,
    minimumControlTarget: has44pxControls ? "44px" : null,
  };
  assert.deepEqual(infusionSnapshot, expected.infusions);
});
