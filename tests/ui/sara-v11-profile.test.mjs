import test from "node:test";
import assert from "node:assert/strict";
import { sara } from "../../data/sara.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import {
  renderProfile,
  resetProfileEditing,
  toggleProfileEditing,
} from "../../scripts/render/render-profile.js";
import { SARA_PROFILE_FEATS } from "../../scripts/rules/reference.js";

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

function renderSara(editing = false) {
  resetProfileEditing("sara-velaris");
  if (editing) toggleProfileEditing("sara-velaris");
  const root = { innerHTML: "" };
  withSaraDom(() => renderProfile(root, structuredClone(sara), getDerivedStats(sara)));
  return root.innerHTML;
}

test("WP-B: Sara profile has 5 main and 3 passive stat tiles with derived values", () => {
  const derived = getDerivedStats(sara);
  const html = renderSara();
  assert.equal((html.match(/class="stats five"/g) ?? []).length, 1);
  assert.equal((html.match(/class="stats three"/g) ?? []).length, 1);
  assert.match(html, /Пассивные чувства/);
  assert.match(html, new RegExp(`<small>Восприятие</small><b>${derived.passivePerception}</b>`));
  assert.match(html, new RegExp(`<small>Проницательность</small><b>${derived.passiveInsight}</b>`));
  assert.match(html, new RegExp(`<small>Расследование</small><b>${derived.passiveInvestigation}</b>`));
  assert.doesNotMatch(html, /<p class="note profile-passives"/);
  const speedFeet = derived.monk?.speedFeet ?? 30;
  assert.match(html, new RegExp(`<b aria-label="${speedFeet} футов">${speedFeet}</b>`));
});

test("WP-B: roll hooks, proficiency indicator, level controls and portrait hook remain", () => {
  const html = renderSara();
  assert.equal((html.match(/data-open-character-roll/g) ?? []).length, 30);
  assert.match(html, /data-roll-kind="ability-check"/);
  assert.match(html, /data-roll-kind="saving-throw"/);
  assert.match(html, /button.ava|<button type="button" class="ava"/);
  assert.match(html, /data-portrait-pick/);
  assert.match(html, /portraitFileInput.*click/);
  assert.match(html, /aria-label="Бросить спасбросок: Телосложение,[^"]*владение \(13 ур\.\)"/);
  assert.equal((html.match(/<span class="ability-card-stat-badge" aria-hidden="true"><\/span>/g) ?? []).length, 3);
  assert.doesNotMatch(html, />владение<\/small>/);

  const editing = renderSara(true);
  assert.equal((editing.match(/data-action="level-adjust"/g) ?? []).length, 2);
  assert.match(editing, /data-delta="-1"[^>]*aria-label="Понизить уровень"/);
  assert.match(editing, /data-delta="1"[^>]*aria-label="Повысить уровень"/);
  assert.match(editing, /icon (?:plus|minus)|<svg/);
  assert.match(editing, /Режим правки/);
  assert.doesNotMatch(editing, /броски остаются доступными/);
});

test("WP-B: race, background and feats are populated and feat count matches level", () => {
  const html = renderSara();
  assert.match(html, /Раса: Юань-ти/);
  assert.match(html, /Предыстория:/);
  assert.match(html, /Тёмное зрение/);
  assert.match(html, /Связи в преступном мире/);
  assert.doesNotMatch(html, /undefined|null|\[object Object\]/);

  const level = sara.profile.level;
  const available = SARA_PROFILE_FEATS.filter((feature) => feature.level <= level);
  assert.match(html, new RegExp(`Черты и умения \\(${available.length}\\)`));
  assert.equal((html.match(/<details class="feature-card feat"/g) ?? []).length, available.length);
});
