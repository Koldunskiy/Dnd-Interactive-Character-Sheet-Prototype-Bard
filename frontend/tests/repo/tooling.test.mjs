import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const rootRead = (file) => fs.readFileSync(`../${file}`, "utf8");

test("WAVE1-A2: package.json exposes test, lint and format scripts and keeps the old ones", () => {
  const { scripts } = readJson("package.json");
  for (const name of ["prepare:web", "character:new", "character:build", "character:check", "test:e2e"]) {
    assert.equal(typeof scripts[name], "string", name);
  }
  assert.equal(scripts.test, 'node --test "tests/**/*.test.mjs"');
  assert.match(scripts.lint, /^eslint \. --max-warnings=\d+$/);
  assert.match(scripts.format, /prettier --write/);
  assert.match(scripts["format:check"], /prettier --check/);
});

test("WAVE1-A2: lint and format configs exist and are hidden from Cloudflare assets", () => {
  assert.equal(fs.existsSync("eslint.config.mjs"), true);
  assert.equal(fs.existsSync(".prettierrc.json"), true);
  const ignore = fs.readFileSync(".assetsignore", "utf8");
  assert.match(ignore, /^\/eslint\.config\.mjs$/m);
  assert.match(ignore, /^\/\.prettierrc\.json$/m);
});

test("WAVE1-A2: frontend CI runs lint, unit tests and e2e from the frontend directory", () => {
  const workflow = rootRead(".github/workflows/frontend.yml");
  assert.match(workflow, /working-directory: frontend/);
  assert.match(workflow, /npm ci/);
  assert.match(workflow, /npm run lint/);
  assert.match(workflow, /npm test/);
  assert.match(workflow, /npm run test:e2e/);
  assert.match(workflow, /node-version: 22/);
});
