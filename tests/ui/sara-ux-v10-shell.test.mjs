import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  CHARACTER_DESCRIPTORS,
  usesSheetShell,
} from "../../scripts/characters.js";
import {
  applySaraUxBodyClasses,
  applySaraUxV12,
  setSaraUxV12,
} from "../../scripts/render/shared/sara-ux-flag.js";

test("Sara UX v10 shell class, tabs, and stylesheet links", async () => {
  const html = await readFile(new URL("../../index.html", import.meta.url), "utf8");

  assert.deepEqual(
    CHARACTER_DESCRIPTORS["sara-velaris"].tabs,
    ["profile", "sheet", "melee", "techniques", "inventory", "lore", "technique-book"],
  );
  assert.deepEqual(CHARACTER_DESCRIPTORS.aurelia.tabs, [
    "profile", "sheet", "melee", "spells", "inventory", "lore", "spell-library",
  ]);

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

  page.dataset = { screen: "sheet", characterId: "sara-velaris" };
  setSaraUxV12(false);
  applySaraUxBodyClasses({ page, body: document.body });
  applySaraUxV12({ page, body: document.body });
  assert.equal(bodyClasses.has("sara-ux"), true);
  assert.equal(bodyClasses.has("sx-v11"), true);
  assert.equal(bodyClasses.has("sx-v12"), true);
  assert.equal(usesSheetShell("sara-velaris", "sheet"), true);
  assert.equal(usesSheetShell("edvin-kholt", "sheet"), true);

  page.dataset = { screen: "sheet", characterId: "aurelia" };
  applySaraUxBodyClasses({ page, body: document.body });
  applySaraUxV12({ page, body: document.body });
  assert.equal(bodyClasses.has("sara-ux"), true);
  assert.equal(bodyClasses.has("sx-v11"), true);
  assert.equal(usesSheetShell("aurelia", "sheet"), true);

  setSaraUxV12(false);
  page.dataset = { screen: "sheet", characterId: "aurelia-legacy-fixture" };
  applySaraUxBodyClasses({ page, body: document.body });
  applySaraUxV12({ page, body: document.body });
  assert.equal(bodyClasses.has("sara-ux"), false);
  assert.equal(bodyClasses.has("sx-v11"), false);
  assert.equal(usesSheetShell("aurelia-legacy-fixture", "legacy"), true);
  page.dataset = { screen: "sheet", characterId: "aurelia" };

  setSaraUxV12(true);
  applySaraUxV12({ page, body: document.body, enabled: true });
  assert.equal(bodyClasses.has("sx-v12"), true);
  setSaraUxV12(false);

  page.dataset = { screen: "characters", characterId: "sara-velaris" };
  applySaraUxBodyClasses({ page, body: document.body });
  assert.equal(bodyClasses.has("sara-ux"), false);
});
