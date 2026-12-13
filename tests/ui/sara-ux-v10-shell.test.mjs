import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { CHARACTER_DESCRIPTORS } from "../../scripts/characters.js";

test("Sara UX v10 shell class, tabs, and stylesheet links", async () => {
  const html = await readFile(new URL("../../index.html", import.meta.url), "utf8");
  const appSource = await readFile(new URL("../../scripts/app.js", import.meta.url), "utf8");

  assert.deepEqual(
    CHARACTER_DESCRIPTORS["sara-velaris"].tabs,
    ["profile", "melee", "techniques", "inventory", "lore"],
  );
  assert.deepEqual(CHARACTER_DESCRIPTORS.aurelia.tabs, [
    "profile", "melee", "spells", "inventory", "lore", "spell-library",
  ]);

  assert.match(appSource, /function syncSaraUxClass\(\) \{/);
  assert.match(appSource, /document\.body\.classList\.toggle\("sara-ux", Boolean\(page\) && page\.dataset\.screen === "sheet" && page\.dataset\.characterId === "sara-velaris"\)/);
  assert.equal((appSource.match(/syncSaraUxClass\(\);/g) ?? []).length >= 3, true);

  const previewIndex = html.indexOf('href="./styles/preview-03.css"');
  const v10Index = html.indexOf('href="./styles/sara-ux-v10.css"');
  const bridgeIndex = html.indexOf('href="./styles/sara-ux-bridge.css"');
  assert.ok(previewIndex >= 0);
  assert.ok(v10Index > previewIndex);
  assert.ok(bridgeIndex > v10Index);

  const page = { dataset: {} };
  const bodyClasses = new Set();
  const document = {
    body: {
      classList: {
        toggle(className, enabled) {
          if (enabled) bodyClasses.add(className);
          else bodyClasses.delete(className);
        },
      },
    },
    querySelector(selector) {
      return selector === ".page" ? page : null;
    },
  };

  function syncSaraUxClassForFixture() {
    document.body.classList.toggle(
      "sara-ux",
      Boolean(page) && page.dataset.screen === "sheet" &&
        page.dataset.characterId === "sara-velaris",
    );
    document.body.classList.toggle(
      "sx-v11",
      Boolean(page) && page.dataset.screen === "sheet" &&
        page.dataset.characterId === "sara-velaris",
    );
  }

  page.dataset = { screen: "sheet", characterId: "sara-velaris" };
  syncSaraUxClassForFixture();
  assert.equal(bodyClasses.has("sara-ux"), true);
  assert.equal(bodyClasses.has("sx-v11"), true);

  page.dataset = { screen: "sheet", characterId: "aurelia" };
  syncSaraUxClassForFixture();
  assert.equal(bodyClasses.has("sara-ux"), false);
  assert.equal(bodyClasses.has("sx-v11"), false);

  page.dataset = { screen: "characters", characterId: "sara-velaris" };
  syncSaraUxClassForFixture();
  assert.equal(bodyClasses.has("sara-ux"), false);
});
