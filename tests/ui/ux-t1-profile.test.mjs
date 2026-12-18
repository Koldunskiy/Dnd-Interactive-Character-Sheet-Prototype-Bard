import test from "node:test";
import assert from "node:assert/strict";
import { sara } from "../../data/sara.js";
import { character as aurelia } from "../../data/character.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import {
  renderProfile,
  toggleProfileEditing,
  resetProfileEditing,
} from "../../scripts/render/render-profile.js";
import { setSaraUxV12 } from "../../scripts/render/shared/sara-ux-flag.js";

function withProfileDom(fn) {
  const previousDocument = globalThis.document;
  const previousWindow = globalThis.window;
  const page = { dataset: { characterId: "sara-velaris" } };
  globalThis.document = {
    activeElement: null,
    querySelectorAll: () => [],
    querySelector: (selector) => selector === ".page" ? page : null,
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

function renderSara(overrides = {}) {
  const state = structuredClone(sara);
  Object.assign(state.profile, overrides.profile ?? {});
  if (overrides.abilitiesEditable != null) {
    state.ui.abilitiesEditable = overrides.abilitiesEditable;
  }
  resetProfileEditing("sara-velaris");
  const root = { innerHTML: "" };
  renderProfile(root, state, getDerivedStats(state));
  return { state, root };
}

function visibleButtonText(markup) {
  return [...markup.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/gi)]
    .map((match) => match[1].replace(/<[^>]+>/g, "").trim())
    .join(" ");
}

test("U1.1: Sara ability table has six rows and exactly two roll buttons per row", () => {
  withProfileDom(() => {
    const { state, root } = renderSara();
    const rows = [...root.innerHTML.matchAll(/<tr class="profile-ability-row"[\s\S]*?<\/tr>/g)];
    assert.equal(rows.length, 6);
    for (const ability of ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"]) {
      const row = rows.find((match) => match[0].includes(`data-sara-ability="${ability}"`))?.[0];
      assert.ok(row, `missing row ${ability}`);
      assert.equal((row.match(/data-open-character-roll/g) ?? []).length, 2);
      assert.match(row, /data-roll-kind="ability-check"/);
      assert.match(row, /data-roll-kind="saving-throw"/);
      assert.match(row, new RegExp(`data-roll-id="${ability}"`));
      assert.match(row, /aria-label="Бросить (проверку|спасбросок):/);
    }
    assert.doesNotMatch(visibleButtonText(root.innerHTML), /Бросить/);
  });
});

test("U1.2/U6.1: Constitution saving throw shows proficiency at level 13 without 13 ур suffix", () => {
  withProfileDom(() => {
    const level13 = renderSara({ profile: { level: 13 } });
    assert.match(level13.root.innerHTML, /class="ability-card-stat-badge"/);
    assert.match(level13.root.innerHTML, /title="Владение \(13 ур\.\)"[^>]*aria-label="Бросить спасбросок: Телосложение,[^"]*владение \(13 ур\.\)"/);
    assert.doesNotMatch(level13.root.innerHTML, /владение \d+ ур\./);

    const level12 = renderSara({ profile: { level: 12 } });
    const constitutionRow = [...level12.root.innerHTML.matchAll(/<tr class="profile-ability-row" data-sara-ability="constitution"[\s\S]*?<\/tr>/g)][0]?.[0] ?? "";
    assert.doesNotMatch(constitutionRow, /ability-card-stat-badge|Владение спасброском Телосложения/);
  });
});

test("U1.3: Sara skills are one roll button per row; editing uses skill toggles without rolls", () => {
  withProfileDom(() => {
    const { state, root } = renderSara();
    assert.equal((root.innerHTML.match(/class="profile-skill-card profile-skill-card--button"/g) ?? []).length, 18);
    assert.equal((root.innerHTML.match(/<button\b[^>]*data-open-character-roll[^>]*>/g) ?? []).length, 30);

    toggleProfileEditing("sara-velaris");
    const editingRoot = { innerHTML: "" };
    renderProfile(editingRoot, state, getDerivedStats(state));
    assert.doesNotMatch(editingRoot.innerHTML, /profile-skill-card--button/);
    assert.ok((editingRoot.innerHTML.match(/data-action="skill-toggle"/g) ?? []).length >= 36);
  });
});

test("U1.4: level-adjust exists only during profile editing and Sara summary stays 3x2", () => {
  withProfileDom(() => {
    const { state, root } = renderSara();
    assert.doesNotMatch(root.innerHTML, /data-action="level-adjust"/);
    assert.equal((root.innerHTML.match(/class="hero-stat-card/g) ?? []).length, 8);

    toggleProfileEditing("sara-velaris");
    const editingRoot = { innerHTML: "" };
    renderProfile(editingRoot, state, getDerivedStats(state));
    assert.equal((editingRoot.innerHTML.match(/data-action="level-adjust"/g) ?? []).length, 2);
  });
});

test("U1.5: Sara profile has exactly one toggle-profile-edit button", () => {
  withProfileDom(() => {
    const { root } = renderSara();
    assert.equal((root.innerHTML.match(/data-action="toggle-profile-edit"/g) ?? []).length, 1);
  });
});

test("U1.6: Sara feature and summary disclosures are closed by default", () => {
  withProfileDom(() => {
    const { root } = renderSara();
    const featureCards = [...root.innerHTML.matchAll(/<details\b[^>]*class="feature-card[^"]*"[^>]*>/g)];
    assert.ok(featureCards.length > 0);
    for (const match of featureCards) assert.doesNotMatch(match[0], /\bopen\b/);
    assert.doesNotMatch(root.innerHTML, /<details class="profile-summary-disclosure[^"]*"[^>]*\bopen\b/);
  });
});

test("U1.7: Sara passive perception and insight values come from derived stats", () => {
  withProfileDom(() => {
    const { state, root } = renderSara();
    const derived = getDerivedStats(state);
    const perception = 10 + derived.skills.perception;
    const insight = 10 + derived.skills.insight;
    const investigation = 10 + derived.skills.investigation;
    assert.equal(perception, 14);
    assert.equal(insight, 19);
    assert.equal(investigation, 9);
    assert.match(root.innerHTML, /Пассивные чувства/);
    assert.match(root.innerHTML, /<small>Восприятие<\/small><b>14<\/b>/);
    assert.match(root.innerHTML, /<small>Проницательность<\/small><b>19<\/b>/);
    assert.match(root.innerHTML, /<small>Расследование<\/small><b>9<\/b>/);
  });
});

test("U1/Aurelia: Aurelia keeps ability grid and has no Sara skill roll buttons", () => {
  withProfileDom(() => {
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
      matchMedia: () => ({ matches: true, addEventListener() {}, addListener() {} }),
    };
    const root = { innerHTML: "" };
    setSaraUxV12(true);
    renderProfile(root, structuredClone(aurelia), getDerivedStats(aurelia));
    assert.match(root.innerHTML, /role="table"/);
    assert.equal((root.innerHTML.match(/role="rowheader"/g) ?? []).length, 6);
    assert.equal((root.innerHTML.match(/role="columnheader"/g) ?? []).length, 3);
    assert.equal((root.innerHTML.match(/role="cell"/g) ?? []).length, 12);
    assert.doesNotMatch(root.innerHTML, /profile-skill-card--button|data-open-character-roll[^>]*data-roll-id="(?:acrobatics|sleightOfHand|stealth)"/);
    setSaraUxV12(false);
  });
});

test("U1.2/Aurelia: level 13 does not add a constitution save badge for Aurelia", () => {
  const count = (level) => {
    let markup = "";
    withProfileDom(() => {
      const previousDocument = globalThis.document;
      globalThis.document = {
        activeElement: null,
        querySelectorAll: () => [],
        querySelector: (selector) => selector === ".page" ? { dataset: { characterId: "aurelia" } } : null,
      };
      try {
        const state = structuredClone(aurelia);
        state.profile.level = level;
        state.savingThrows ??= {};
        state.savingThrows.constitution = { ...(state.savingThrows.constitution ?? {}), proficient: false };
        const root = { innerHTML: "" };
        renderProfile(root, state, getDerivedStats(state));
        markup = root.innerHTML;
      } finally {
        globalThis.document = previousDocument;
      }
    });
    return (markup.match(/ability-card-stat-badge">Владение</g) ?? []).length;
  };
  assert.equal(count(13), count(12));
});
