import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { character as aurelia } from "../../data/character.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";

globalThis.window = {
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  confirm: () => true,
  alert() {},
};

const { createActionHandlers } = await import("../../scripts/action-handlers.js");
const actions = createActionHandlers({ resetState: () => {} });

async function readArchitecture() {
  return readFile(new URL("../../docs/architecture.md", import.meta.url), "utf8");
}

function bardAtLevel(level) {
  const character = structuredClone(aurelia);
  character.profile.level = level;
  character.classFeatures = [];
  character.combat.bardicInspiration.current = 0;
  return character;
}

test("the inspiration refresh period follows the level, not the saved text", () => {
  for (let level = 1; level <= 20; level += 1) {
    const character = structuredClone(aurelia);
    character.profile.level = level;
    character.combat.bardicInspiration.refresh =
      level >= 5 ? "Долгий отдых" : "Короткий или долгий отдых";

    const { bardicInspiration } = getDerivedStats(character);

    assert.equal(bardicInspiration.restoresOnShortRest, level >= 5, `flag, level ${level}`);
    assert.equal(
      bardicInspiration.refresh,
      level >= 5 ? "Короткий или долгий отдых" : "Долгий отдых",
      `text, level ${level}`,
    );
  }
});

test("a short rest restores the inspiration from level 5 without a feature record", () => {
  for (const level of [5, 12, 20]) {
    const character = bardAtLevel(level);
    const { max } = getDerivedStats(character).bardicInspiration;

    actions["short-rest"](character, null);

    assert.ok(max > 0, `max, level ${level}`);
    assert.equal(character.combat.bardicInspiration.current, max, `level ${level}`);
  }
});

test("a short rest does not restore the inspiration below level 5", () => {
  for (const level of [1, 4]) {
    const character = bardAtLevel(level);

    actions["short-rest"](character, null);

    assert.equal(character.combat.bardicInspiration.current, 0, `level ${level}`);
  }
});

test("a long rest restores the inspiration on every level", () => {
  for (const level of [1, 4, 5]) {
    const character = bardAtLevel(level);
    const { max } = getDerivedStats(character).bardicInspiration;

    actions["long-rest"](character, null);

    assert.equal(character.combat.bardicInspiration.current, max, `level ${level}`);
  }
});

test("the architecture notes describe the inspiration refresh rule", async () => {
  const text = await readArchitecture();

  assert.match(text, /restoresOnShortRest/);
  assert.match(text, /Font of Inspiration/);
});
