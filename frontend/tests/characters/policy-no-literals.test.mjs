import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("class policies do not embed the Sara character id", async () => {
  for (const file of [
    "../../scripts/action-handlers.js",
    "../../scripts/actions/incoming-event.js",
    "../../scripts/app.js",
  ]) {
    const source = await readFile(new URL(file, import.meta.url), "utf8");
    assert.doesNotMatch(source, /sara-velaris/);
  }
});
