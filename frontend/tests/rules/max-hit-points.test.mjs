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

const CASES = [
  { hitDie: 8, constitution: 3, expected: [4, 5, 6, 7, 8] },
  { hitDie: 8, constitution: 1, expected: [3, 4, 5, 6, 7] },
  { hitDie: 6, constitution: 3, expected: [2, 3, 4, 5, 6] },
  { hitDie: 6, constitution: 1, expected: [1, 2, 3, 4, 5] },
];

function formulaBard(level, hitDie, constitution) {
  const character = structuredClone(aurelia);
  character.profile.level = level;
  character.combat.hitDie = hitDie;
  character.abilities.constitution = constitution;
  delete character.combat.hp.max;
  delete character.combat.hp.maxOverride;
  return character;
}

for (const { hitDie, constitution, expected } of CASES) {
  test(`max HP gains at least 1 per level: d${hitDie}, Constitution ${constitution}, levels 1-5`, () => {
    const actual = [1, 2, 3, 4, 5].map(
      (level) => getDerivedStats(formulaBard(level, hitDie, constitution)).maxHitPoints,
    );

    assert.deepEqual(actual, expected);
  });
}

function levelStep(delta) {
  const state = structuredClone(aurelia);
  state.abilities.constitution = 1;
  const before = Number(state.combat.hp.maxOverride);
  actions["level-adjust"](state, { dataset: { delta: String(delta) } });
  return { before, after: Number(state.combat.hp.maxOverride) };
}

test("level up with a negative Constitution modifier raises a fixed max HP by at least 1", () => {
  const { before, after } = levelStep(1);

  assert.equal(after, before + 1);
});

test("level down with a negative Constitution modifier lowers a fixed max HP by 1", () => {
  const { before, after } = levelStep(-1);

  assert.equal(after, before - 1);
});

test("the architecture notes describe the level and max HP rules", async () => {
  const text = await readArchitecture();

  assert.match(text, /## Правила механик листа/);
  assert.match(text, /clampCharacterLevel/);
  assert.match(text, /прибавка за уровень не меньше 1/);
});
