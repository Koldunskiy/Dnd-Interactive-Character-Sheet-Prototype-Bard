import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

test("Artificer spells stay outside the baseline library until character selection", async () => {
  const scenario = fileURLToPath(new URL("./artificer-spell-isolation-process.mjs", import.meta.url));
  const result = spawnSync(process.execPath, [scenario], {
    cwd: fileURLToPath(new URL("../../", import.meta.url)),
    encoding: "utf8",
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
});
