import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  buildManifest,
  checkCharacters,
  collectCharacterModules,
} from "../../tools/character-tools.mjs";
import { scaffoldCharacter } from "../../tools/character-scaffold.mjs";

async function createRoot() {
  const root = await mkdtemp(join(tmpdir(), "character-scaffold-"));
  await mkdir(join(root, "data"), { recursive: true });
  await mkdir(join(root, "assets"), { recursive: true });
  await mkdir(join(root, "scripts"), { recursive: true });
  await writeFile(join(root, "package.json"), JSON.stringify({ type: "module" }));
  return root;
}

const OPTIONS = {
  id: "tool-test-hero",
  name: "Тестовый герой",
  className: "Воин",
  subclass: "Чемпион",
  level: 5,
  theme: "steel-brass",
};

test("scaffold creates a data module and a manifest entry that pass every check", async () => {
  const root = await createRoot();
  try {
    const created = await scaffoldCharacter({ projectRoot: root, options: OPTIONS });
    assert.equal(created.file, "data/tool-test-hero.js");
    assert.equal(created.exportName, "toolTestHero");
    const manifest = await readFile(join(root, "scripts", "character-manifest.generated.js"), "utf8");
    assert.match(manifest, /id: "tool-test-hero",/);
    assert.match(manifest, /level: 5,/);
    assert.match(manifest, /load: \(\) => import\("\.\.\/data\/tool-test-hero\.js"\),/);
    assert.deepEqual(await checkCharacters({ projectRoot: root }), []);
    const modules = await collectCharacterModules({ projectRoot: root });
    assert.equal(modules.length, 1);
    const profile = modules[0].defaults.profile;
    assert.equal(profile.rulesetId, "generic-2014");
    assert.equal(profile.media, null);
    assert.equal(modules[0].meta.descriptor.classModule, "generic");
    assert.equal(modules[0].meta.descriptor.persistence.validator, "generic");
    assert.equal(modules[0].defaults.skills.length, 18);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("two scaffolded characters get distinct ids and storage keys", async () => {
  const root = await createRoot();
  try {
    await scaffoldCharacter({ projectRoot: root, options: OPTIONS });
    await scaffoldCharacter({ projectRoot: root, options: { ...OPTIONS, id: "second-hero", name: "Второй герой" } });
    const built = await buildManifest({ projectRoot: root });
    assert.deepEqual(built.entries.map((entry) => entry.id), ["second-hero", "tool-test-hero"]);
    const keys = built.entries.map((entry) => entry.descriptor.storageKey);
    assert.equal(new Set(keys).size, 2);
    assert.deepEqual(await checkCharacters({ projectRoot: root }), []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("scaffold rejects bad input and leaves no files behind", async () => {
  const root = await createRoot();
  try {
    const cases = [
      [{ ...OPTIONS, id: "aurelia" }, /Character id is already used/],
      [{ ...OPTIONS, id: "Bad Id" }, /Invalid id/],
      [{ ...OPTIONS, classModule: "monk" }, /supports only/],
      [{ ...OPTIONS, rulesetId: "bard-2014-swords" }, /supports only/],
      [{ ...OPTIONS, theme: "neon" }, /Unknown theme: neon\./],
      [{ ...OPTIONS, level: 0 }, /level/],
      [{ ...OPTIONS, name: "" }, /name/],
      [{ ...OPTIONS, file: "Bad File" }, /Invalid file/],
    ];
    for (const [options, pattern] of cases) {
      await assert.rejects(scaffoldCharacter({ projectRoot: root, options }), pattern);
    }
    assert.deepEqual(await readdir(join(root, "data")), []);
    await scaffoldCharacter({ projectRoot: root, options: OPTIONS });
    await assert.rejects(scaffoldCharacter({ projectRoot: root, options: OPTIONS }), /already/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("scaffold rolls back its data file when the manifest cannot be built", async () => {
  const root = await createRoot();
  try {
    await writeFile(join(root, "data", "broken.js"), [
      "export const broken = { profile: { id: \"broken-hero\", name: \"Сломанный\", className: \"Воин\", subclass: \"Тест\", level: 3 } };",
      "export const characterMeta = { exportName: \"broken\", descriptor: { storageKey: \"k\" } };",
      "",
    ].join("\n"));
    await assert.rejects(scaffoldCharacter({ projectRoot: root, options: OPTIONS }), /broken\.js/);
    assert.deepEqual(await readdir(join(root, "data")), ["broken.js"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("checkCharacters reports a missing portrait file and a stale manifest", async () => {
  const root = await createRoot();
  try {
    await scaffoldCharacter({ projectRoot: root, options: OPTIONS });
    const file = join(root, "data", "tool-test-hero.js");
    const source = await readFile(file, "utf8");
    assert.ok(source.includes("\"media\": null"));
    await writeFile(file, source.replace("\"media\": null", "\"media\": { \"type\": \"image\", \"src\": \"./assets/missing.webp\" }"));
    const problems = (await checkCharacters({ projectRoot: root })).join("\n");
    assert.match(problems, /stale or missing/);
    assert.match(problems, /media file is missing: assets\/missing\.webp/);
    await writeFile(join(root, "assets", "missing.webp"), "x");
    await buildManifest({ projectRoot: root, write: true });
    assert.deepEqual(await checkCharacters({ projectRoot: root }), []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
