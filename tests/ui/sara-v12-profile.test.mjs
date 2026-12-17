import test from "node:test";
import assert from "node:assert/strict";
import { sara } from "../../data/sara.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import {
  renderProfile,
  resetProfileEditing,
  saraSkillsUiState,
} from "../../scripts/render/render-profile.js";
import { setSaraUxV12 } from "../../scripts/render/shared/sara-ux-flag.js";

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

test("V12 profile uses compact ability and skill disclosure markup", () => {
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
    assert.equal((root.innerHTML.match(/data-sara-skill=/g) ?? []).length, 8);
    assert.match(root.innerHTML, /Показать все 18/);
    assert.match(root.innerHTML, /aria-expanded="false"/);
    assert.match(root.innerHTML, /aria-controls="saraSkillsContent"/);
  } finally {
    setSaraUxV12(false);
  }
});

test("D-01 Sara skill UI state is modular and escaped query markup is v12-only", () => {
  setSaraUxV12(true);
  saraSkillsUiState.set("sara-velaris", { expanded: false, query: "<b>Вос" });
  resetProfileEditing("sara-velaris");
  const root = { innerHTML: "", dataset: {}, querySelector: () => null };
  withSaraDom(() => renderProfile(root, structuredClone(sara), getDerivedStats(sara)));
  assert.match(root.innerHTML, /Свернуть/);
  assert.match(root.innerHTML, /aria-expanded="true"/);
  assert.match(root.innerHTML, /value="&lt;b&gt;Вос"/);
  assert.equal(saraSkillsUiState.get("sara-velaris").expanded, false);
  setSaraUxV12(false);
  saraSkillsUiState.clear();
});
