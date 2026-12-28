import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { choiceEmblem } from "../../scripts/render/character-choice.js";

const expected = JSON.parse(
  readFileSync(new URL("../snapshots/picker/emblems.json", import.meta.url), "utf8"),
);

test("built-in picker emblems stay byte-identical", () => {
  assert.equal(choiceEmblem("aurelia"), expected.aurelia);
  assert.equal(choiceEmblem("sara-velaris"), expected["sara-velaris"]);
  assert.equal(choiceEmblem("edvin-kholt"), expected["edvin-kholt"]);
  assert.equal(choiceEmblem("unknown-hero"), expected.unknown);
});
