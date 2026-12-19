import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("Aurelia and Edvin profile fold implementation is unified", async () => {
  const source = await readFile(new URL("../../scripts/render/render-profile.js", import.meta.url), "utf8");
  assert.match(source, /isSara \|\| isShellProfile/);
  assert.match(source, /<h2>Подробнее<\/h2>/);
  assert.match(source, /data-sara-key="profile-race"/);
  assert.match(source, /data-sara-key="profile-background"/);
  assert.match(source, /data-sara-key="profile-class-features"/);
  assert.match(source, /data-profile-disclosure="class-feature-\$\{index\}"/);
});
