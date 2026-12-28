import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

const ALLOWED_SARA = [
  "data/sara.js",
  "scripts/characters.js",
  "scripts/functional-mutations.js",
  "scripts/migrations/sara-build-20261031.js",
  "scripts/battle/command-registry.js",
  "scripts/render/character-choice.js",
  "scripts/render/render-techniques.js",
  "scripts/render/sara-dom.js",
  "styles/sara-ux-v12.css",
];

const ALLOWED_EDVIN = [
  "data/edvin.js",
  "scripts/characters.js",
  "scripts/render/character-choice.js",
  "scripts/storage.js",
];

const SOURCE_ROOTS = ["scripts", "data", "styles"];

async function listFiles(root) {
  const entries = await readdir(root, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const absolute = path.join(root, entry.name);
    if (entry.isDirectory()) {
      files.push(...await listFiles(absolute));
    } else if (/\.(?:js|mjs|css)$/.test(entry.name)) {
      files.push(absolute);
    }
  }
  return files;
}

test("character id bindings stay within the exact allowlists", async () => {
  const files = [];
  for (const root of SOURCE_ROOTS) {
    files.push(...await listFiles(root));
  }
  files.push("index.html");

  async function findBindings(characterId) {
    const matches = [];
    for (const file of files) {
      const source = await readFile(file, "utf8");
      if (source.includes(characterId)) {
        matches.push(file.replaceAll(path.sep, "/"));
      }
    }
    return matches.sort();
  }

  assert.deepEqual(await findBindings("sara-velaris"), [...ALLOWED_SARA].sort());
  assert.deepEqual(await findBindings("edvin-kholt"), [...ALLOWED_EDVIN].sort());
});
