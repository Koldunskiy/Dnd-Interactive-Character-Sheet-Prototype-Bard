import test from "node:test";
import assert from "node:assert/strict";
import { sara } from "../../data/sara.js";
import { edvin } from "../../data/edvin.js";
import { character as aurelia } from "../../data/character.js";
import { mergeCharacterState } from "../../scripts/storage.js";
import { openCharacterSession, getState } from "../../scripts/state.js";

function persistedWith(base, media) {
  const persisted = structuredClone(base);
  persisted.profile.media = media;
  return persisted;
}

for (const [key, base] of [["sara", sara], ["edvin", edvin]]) {
  test(`UI-PORT-02: saved profile.media null does not hide the ${key} default portrait`, () => {
    const merged = mergeCharacterState(base, persistedWith(base, null));
    assert.deepEqual(merged.profile.media, base.profile.media);
    assert.equal(merged.profile.media.src, `./assets/portrait-${key}.mp4`);
  });

  test(`UI-PORT-02: a stale saved ${key} media object is replaced by the default one`, () => {
    const stale = { type: "image", src: "./assets/old.png", poster: "", alt: "old" };
    const merged = mergeCharacterState(base, persistedWith(base, stale));
    assert.deepEqual(merged.profile.media, base.profile.media);
  });
}

test("UI-PORT-02: the merged media is a copy, not the shared defaults object", () => {
  const merged = mergeCharacterState(edvin, persistedWith(edvin, null));
  assert.notEqual(merged.profile.media, edvin.profile.media);
  merged.profile.media.src = "changed";
  assert.equal(edvin.profile.media.src, "./assets/portrait-edvin.mp4");
});

test("UI-PORT-02: other saved profile fields still win over defaults", () => {
  const persisted = persistedWith(edvin, null);
  persisted.profile.summary = "saved summary";
  const merged = mergeCharacterState(edvin, persisted);
  assert.equal(merged.profile.summary, "saved summary");
});

test("UI-PORT-02: Aurelia media is unchanged by the merge", () => {
  const merged = mergeCharacterState(aurelia, structuredClone(aurelia));
  assert.deepEqual(merged.profile.media, aurelia.profile.media);
});

test("UI-PORT-02: a base without profile.media is not given one", () => {
  const base = structuredClone(edvin);
  delete base.profile.media;
  const persisted = persistedWith(base, null);
  const merged = mergeCharacterState(base, persisted);
  assert.equal(merged.profile.media, null);
});

test("UI-PORT-02: opening Edvin with a saved sheet that has media null shows the default portrait", () => {
  const persisted = persistedWith(edvin, null);
  const result = openCharacterSession("edvin-kholt", () => ({ status: "loaded", state: persisted, migrations: [] }));
  assert.equal(result.status, "loaded");
  assert.deepEqual(getState().profile.media, edvin.profile.media);
});
