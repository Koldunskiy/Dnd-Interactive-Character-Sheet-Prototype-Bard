import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const read = (file) => fs.readFileSync(file, "utf8");
const exists = (file) => fs.existsSync(file);
const rootRead = (file) => fs.readFileSync(path.resolve("..", file), "utf8");
const rootExists = (file) => fs.existsSync(path.resolve("..", file));

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

test("UX-REPO-04: unused portrait media are gone and the used portrait files stay referenced", () => {
  assert.equal(exists("assets/portrait.gif"), false);
  assert.equal(exists("assets/old portrait.mp4"), false);
  assert.equal(exists("assets/portrait.mp4"), true);
  assert.equal(exists("assets/portrait.png"), true);
  assert.equal(exists("assets/portrait.webp"), true);
  const character = read("data/character.js");
  assert.ok(character.includes("./assets/portrait.mp4"));
  assert.ok(character.includes("./assets/portrait.webp"));
  const prepare = read("tools/prepare-web.mjs");
  assert.ok(prepare.includes("assets/portrait.mp4"));
  assert.ok(prepare.includes("assets/portrait.webp"));
});

test("UX-REPO-04: design keeps the live reference and archives the old ones", () => {
  const top = fs.readdirSync("design", { withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => entry.name);
  assert.deepEqual(top, ["sara-unified-template-v11.html"]);
  assert.deepEqual(fs.readdirSync("design/archive").sort(), ["aur-mobile-002.html", "sara-unified-template-v10.html"]);
  assert.ok(read("tests/ui/sara-v11-foundation.test.mjs").includes("design/sara-unified-template-v11.html"));
});

test("UX-REPO-04: the Sara UX v10 stylesheet header points at the archived reference", () => {
  const header = read("styles/sara-ux-v10.css").split(/\r?\n/)[0];
  assert.ok(header.includes("design/archive/sara-unified-template-v10.html"));
  assert.equal(exists("design/archive/sara-unified-template-v10.html"), true);
});

test("UX-REPO-04: finished UX-V11 work packages live in docs/archive with valid internal paths", () => {
  assert.equal(exists("docs/ux-v11"), false);
  assert.equal(exists("docs/archive/ux-v11/README.md"), true);
  assert.equal(exists("docs/archive/ux-v11/requests/WP-B.md"), true);
  for (const file of walk("docs/archive/ux-v11").filter((name) => name.endsWith(".md"))) {
    assert.doesNotMatch(read(file), /docs\/ux-v11\//, file);
  }
  const documents = [["README.md", rootRead("README.md")], ["docs/architecture.md", read("docs/architecture.md")]];
  if (rootExists("AGENTS.md")) documents.unshift(["AGENTS.md", rootRead("AGENTS.md")]);
  for (const [file, text] of documents) {
    assert.doesNotMatch(text, /docs\/ux-v11\//, file);
  }
});

test("UX-REPO-04: .assetsignore hides non-runtime paths and never hides what the app loads", () => {
  const rules = read(".assetsignore").split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith("#"));
  const expected = ["/tests/", "/tools/", "/docs/", "/design/", "/android/", "/integrations/", "/e2e/", "/package.json", "/package-lock.json", "/capacitor.config.json", "/playwright.config.mjs", "/eslint.config.mjs", "/.prettierrc.json", "/node_modules/", "/www/", "/test-results/", "/playwright-report/", "/perf-results/"];
  assert.deepEqual([...rules].sort(), [...expected].sort());
  const hidden = (file) => rules.some((rule) => (rule.endsWith("/") ? file.startsWith(rule.slice(1)) : file === rule.slice(1)));
  for (const runtime of ["index.html", "bardfav.png", "scripts/app.js", "styles/tokens.css", "styles/sara-ux-grimoire.css", "data/character.js", "assets/portrait.mp4", "assets/portrait.png", "assets/portrait.webp", "bardfav-32.png", "bardfav-192.png", "assets/fonts/Inter-400.ttf", "assets/fonts/Inter-400.woff2"]) {
    assert.equal(hidden(runtime), false, runtime);
  }
  for (const tooling of ["tests/ui/ux-vis-03-grimoire.test.mjs", "tools/prepare-web.mjs", "docs/architecture.md", "design/sara-unified-template-v11.html"]) {
    assert.equal(hidden(tooling), true, tooling);
  }
  const index = read("index.html");
  for (const match of index.matchAll(/(?:href|src)="\.\/([^"]+)"/g)) assert.equal(hidden(match[1]), false, match[1]);
});

test("UX-REPO-04: architecture and README describe the real layout", () => {
  const architecture = read("docs/architecture.md");
  const cssCount = fs.readdirSync("styles").filter((name) => name.endsWith(".css")).length;
  assert.ok(architecture.includes(`В каталоге \`styles/\` находится ${cssCount} CSS-файлов.`), "css count");
  const dataLine = architecture.split(/\r?\n/).find((line) => line.startsWith("- `data/` содержит"));
  assert.ok(dataLine, "data line");
  const listed = [...dataLine.matchAll(/`([^`/]+\.js)`/g)].map((match) => match[1]).sort();
  const actual = fs.readdirSync("data").filter((name) => name.endsWith(".js")).sort();
  assert.deepEqual(listed, actual);
  assert.ok(dataLine.includes(`содержит ${actual.length} рабочих`), "data count");
  assert.ok(architecture.includes("PDF не коммитятся"));
  assert.ok(rootRead(".gitignore").includes("tools/**/*.pdf"));
  if (rootExists("AGENTS.md")) assert.ok(rootRead("AGENTS.md").includes("каталог не отслеживается Git"));
  const readme = rootRead("README.md");
  for (const dir of ["scripts", "styles", "data", "assets", "tests", "tools", "docs", "design", "android", "integrations"]) {
    assert.ok(readme.includes(`\`${dir}/\``), dir);
    assert.equal(exists(dir), true, dir);
  }
  assert.doesNotMatch(readme, /\d+ CSS-файлов/);
});

test("WAVE1-A1: wrangler.jsonc at the repository root serves the frontend directory", () => {
  const wrangler = rootRead("wrangler.jsonc");
  assert.match(wrangler, /"directory"\s*:\s*"\.\/frontend"/);
  assert.equal(exists(".assetsignore"), true);
  assert.equal(exists("../.assetsignore"), false);
  assert.equal(exists("../package.json"), false);
});
