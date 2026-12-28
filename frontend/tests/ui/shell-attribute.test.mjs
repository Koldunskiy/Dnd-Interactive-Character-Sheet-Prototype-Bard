import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("sheet presentation sets and removes the data-shell attribute", async () => {
  const source = await readFile(new URL("../../scripts/app.js", import.meta.url), "utf8");
  assert.match(source, /page\.dataset\.shell = isSheetShell \? "sheet" : "legacy"/);
  assert.match(source, /delete page\.dataset\.shell/);
});
