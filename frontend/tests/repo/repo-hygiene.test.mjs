import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const rootRead = (file) => fs.readFileSync(path.resolve("..", file), "utf8");

test("WAVE-A: agent instructions stay local and are ignored by git", () => {
  const lines = rootRead(".gitignore")
    .split(/\r?\n/)
    .map((line) => line.trim());
  assert.ok(lines.includes("/AGENTS.md"));
  assert.ok(lines.includes("/.github/skills/"));
});

test("WAVE-A: the secret scanner covers the full history and extends the default rules", () => {
  const workflow = rootRead(".github/workflows/secrets.yml");
  assert.match(workflow, /actions\/checkout@v6/);
  assert.match(workflow, /fetch-depth:\s*0/);
  assert.match(workflow, /gitleaks\/gitleaks-action@v3/);
  assert.match(rootRead(".gitleaks.toml"), /useDefault\s*=\s*true/);
});
