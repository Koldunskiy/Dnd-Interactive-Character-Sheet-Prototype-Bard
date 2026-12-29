import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  collectFiles,
  getExtraRuntimeFiles,
  toManifestAssetPath,
} from "../../tools/web-files.mjs";

async function createRoot() {
  const root = await mkdtemp(join(tmpdir(), "web-files-"));
  await mkdir(join(root, "data"), { recursive: true });
  await writeFile(join(root, "data", "a.js"), "export const a = 1;\n");
  await writeFile(join(root, "data", "b.js"), "export const b = 1;\n");
  await writeFile(join(root, "data", "notes.txt"), "not a module\n");
  return root;
}

test("collectFiles finds files by extension recursively and sorts them", async () => {
  const root = await createRoot();
  try {
    await mkdir(join(root, "data", "nested"), { recursive: true });
    await writeFile(join(root, "data", "nested", "c.js"), "export const c = 1;\n");
    const files = (await collectFiles(root, "data", ".js")).map((file) => file.split("\\").join("/"));
    assert.deepEqual(files, ["data/a.js", "data/b.js", "data/nested/c.js"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("extra runtime files: unlisted data modules and manifest portraits only", async () => {
  const root = await createRoot();
  try {
    const manifest = [
      { id: "x", media: { type: "video", src: "./assets/portrait-x.mp4", poster: "./assets/portrait-x.webp" } },
      { id: "y", media: { src: "assets/portrait-x.webp" } },
      { id: "z", media: null },
      { id: "w" },
    ];
    const extra = await getExtraRuntimeFiles({
      projectRoot: root,
      manifest,
      knownFiles: ["data/a.js", "assets/portrait-known.webp"],
    });
    assert.deepEqual(extra.data, ["data/b.js"]);
    assert.deepEqual(extra.media, ["assets/portrait-x.mp4", "assets/portrait-x.webp"]);
    const known = await getExtraRuntimeFiles({
      projectRoot: root,
      manifest,
      knownFiles: ["data/a.js", "data/b.js", "assets/portrait-x.mp4", "assets/portrait-x.webp"],
    });
    assert.deepEqual(known, { data: [], media: [] });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("manifest media paths must stay inside assets", () => {
  assert.equal(toManifestAssetPath("./assets/a.webp", "x"), "assets/a.webp");
  assert.equal(toManifestAssetPath("assets/chapters/a.webp", "x"), "assets/chapters/a.webp");
  for (const bad of ["../a.webp", "./../assets/a.webp", "/assets/a.webp", "https://x/assets/a.webp",
    "data/a.js", "assets\\a.webp", "assets/../a.webp", "assets//a.webp", "assets/a.webp?x=1", "assets/a:b.webp"]) {
    assert.throws(() => toManifestAssetPath(bad, "hero"), /Manifest media path is not allowed/, bad);
  }
});

test("prepare-web uses the shared helpers and keeps its literal lists", () => {
  const source = readFileSync("tools/prepare-web.mjs", "utf8");
  assert.match(source, /from "\.\/web-files\.mjs"/);
  assert.match(source, /getExtraRuntimeFiles\(/);
  assert.match(source, /character-manifest\.js/);
  for (const literal of ['"data/character.js"', '"data/sara.js"', '"data/edvin.js"',
    '"assets/portrait.mp4"', '"assets/portrait-sara.mp4"', '"assets/portrait-edvin.mp4"']) {
    assert.ok(source.includes(literal), literal);
  }
});

test("web-files holds no copies of the runtime lists and prepare-web does not import any", () => {
  const helpers = readFileSync("tools/web-files.mjs", "utf8");
  for (const name of ["runtimeDataFiles", "portraitFiles", "fontFiles"]) {
    assert.equal(helpers.includes(name), false, name);
  }
  const prepare = readFileSync("tools/prepare-web.mjs", "utf8");
  for (const name of ["sharedRuntimeDataFiles", "manifestPortraitFiles", "sharedFontFiles", "new Set("]) {
    assert.equal(prepare.includes(name), false, name);
  }
});

test("the real project yields no unexpected extras today", async () => {
  const { CHARACTER_MANIFEST } = await import("../../scripts/character-manifest.js");
  const extra = await getExtraRuntimeFiles({
    projectRoot: process.cwd(),
    manifest: CHARACTER_MANIFEST,
    knownFiles: [],
  });
  assert.ok(Array.isArray(extra.data));
  assert.deepEqual(extra.media, []);
});
