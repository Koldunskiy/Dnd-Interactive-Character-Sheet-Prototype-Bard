import test from "node:test";
import assert from "node:assert/strict";
import { ESLint } from "eslint";

async function lint(source, filePath) {
  const eslint = new ESLint({ cwd: process.cwd() });
  const [result] = await eslint.lintText(source, { filePath });
  return result.messages;
}

test("WAVE1-FIX: undefined names are errors in the new api and sync modules", async () => {
  const messages = await lint("export const value = missingName;\n", "scripts/api/probe.js");
  const hit = messages.find((message) => message.ruleId === "no-undef");
  assert.ok(hit);
  assert.equal(hit.severity, 2);
});

test("WAVE1-FIX: unused variables are errors in the new sync module", async () => {
  const messages = await lint("export const kept = 1;\nconst unused = 2;\n", "scripts/sync/probe.js");
  const hit = messages.find((message) => message.ruleId === "no-unused-vars");
  assert.ok(hit);
  assert.equal(hit.severity, 2);
});

test("WAVE1-FIX: wrapping a caught error without a cause is an error in the new modules", async () => {
  const source = 'export function run(task) {\n  try {\n    task();\n  } catch (error) {\n    throw new Error("wrapped");\n  }\n}\n';
  const messages = await lint(source, "scripts/api/probe.js");
  const hit = messages.find((message) => message.ruleId === "preserve-caught-error");
  assert.ok(hit);
  assert.equal(hit.severity, 2);
});

test("WAVE1-FIX: legacy code keeps warnings instead of errors", async () => {
  const messages = await lint("export const value = missingName;\n", "scripts/app.js");
  const hit = messages.find((message) => message.ruleId === "no-undef");
  assert.ok(hit);
  assert.equal(hit.severity, 1);
});
