import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const workflow = () =>
  fs.readFileSync(path.resolve("..", ".github", "workflows", "pages.yml"), "utf8");

test("WAVE1-FIX: the Pages workflow deploys from main and can be started by hand", () => {
  const text = workflow();
  assert.match(text, /branches:\s*\[main\]/);
  assert.match(text, /workflow_dispatch:/);
  assert.match(text, /pages:\s*write/);
  assert.match(text, /id-token:\s*write/);
  assert.match(text, /name:\s*github-pages/);
  assert.match(text, /actions\/upload-pages-artifact@v4/);
  assert.match(text, /actions\/deploy-pages@v4/);
});

test("WAVE1-FIX: the site is assembled from the same allowlist the e2e static server uses", () => {
  const text = workflow();
  const server = fs.readFileSync("e2e/static-server.mjs", "utf8");
  const dirs = [...server.match(/allowedDirs = new Set\(\[([^\]]+)\]\)/)[1].matchAll(/"([^"]+)"/g)]
    .map((match) => match[1])
    .sort();
  const copied = [...text.matchAll(/frontend\/(scripts|styles|data|assets)\b/g)].map((match) => match[1]);
  assert.deepEqual([...new Set(copied)].sort(), dirs);
  assert.match(text, /frontend\/index\.html/);
  assert.match(text, /frontend\/bardfav\*\.png/);
  assert.ok(!/frontend\/(tests|tools|docs|design|android|e2e|integrations|node_modules)/.test(text));
});

test("WAVE1-FIX: every local file that index.html loads is published", () => {
  const index = fs.readFileSync("index.html", "utf8");
  const refs = [...index.matchAll(/(?:href|src)="\.\/([^"#?]+)/g)].map((match) => match[1]);
  assert.ok(refs.length > 0);
  for (const ref of refs) {
    const top = ref.split("/")[0];
    const published =
      ref === "index.html" ||
      /^bardfav[\w-]*\.png$/.test(ref) ||
      ["scripts", "styles", "data", "assets"].includes(top);
    assert.ok(published, `${ref} would not be published`);
    assert.ok(fs.existsSync(ref), `${ref} does not exist`);
  }
});
