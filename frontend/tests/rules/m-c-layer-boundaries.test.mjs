import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Linter } from "eslint";

const SCRIPTS = fileURLToPath(new URL("../../scripts/", import.meta.url));
const RULES = resolve(SCRIPTS, "rules");
const COMPATIBILITY = resolve(SCRIPTS, "compatibility");
const PRESENTATION = resolve(SCRIPTS, "presentation");
const RENDER = resolve(SCRIPTS, "render");
const RETIRED_REFERENCE = resolve(RULES, "reference.js");

function within(path, root) {
  return path === root || path.startsWith(`${root}${sep}`);
}

function scanModule(text, filename) {
  const path = resolve(filename);
  const lowerLayer = within(path, RULES) || within(path, COMPATIBILITY);
  const boundary = {
    meta: { schema: [] },
    create(context) {
      function check(node, source, dynamic = false) {
        const value = source?.value;
        if (typeof value !== "string") {
          if (dynamic && lowerLayer) {
            context.report({ node, message: "Computed dynamic import in a lower-layer module" });
          }
          return;
        }
        if (!value.startsWith(".")) return;
        const target = resolve(dirname(path), value);
        if (target === RETIRED_REFERENCE || target === RETIRED_REFERENCE.slice(0, -3)) {
          context.report({ node, message: "Retired rules/reference entry point is not allowed" });
        }
        if (lowerLayer && (within(target, PRESENTATION) || within(target, RENDER))) {
          context.report({ node, message: "Lower-layer module depends on presentation/render" });
        }
      }
      return {
        ImportDeclaration(node) { check(node, node.source); },
        ExportNamedDeclaration(node) { if (node.source) check(node, node.source); },
        ExportAllDeclaration(node) { check(node, node.source); },
        ImportExpression(node) { check(node, node.source, true); },
      };
    },
  };
  return new Linter().verify(text, [{
    languageOptions: { ecmaVersion: "latest", sourceType: "module" },
    plugins: { layer: { rules: { boundary } } },
    rules: { "layer/boundary": "error" },
  }], { filename: "module.js" });
}

function javascriptFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return javascriptFiles(path);
    return entry.name.endsWith(".js") ? [path] : [];
  });
}

function assertPolicyViolation(text, filename) {
  const messages = scanModule(text, filename);
  assert.equal(messages.some((item) => item.fatal), false, JSON.stringify(messages));
  assert.ok(messages.some((item) => item.ruleId === "layer/boundary"), text);
}

test("layer gate rejects imports, both re-export forms and literal dynamic imports", () => {
  for (const directory of [RULES, COMPATIBILITY]) {
    const filename = resolve(directory, "example.js");
    for (const text of [
      'import { value } from "../presentation/ru.js";',
      'export { value } from "../presentation/ru.js";',
      'export * from "../render/example.js";',
      'const value = import("../presentation/ru.js");',
      'export * from "../presentation/../render/example.js";',
      'import { value } from "../present\u0061tion/ru.js";',
    ]) assertPolicyViolation(text, filename);
  }
});

test("layer gate rejects unresolved dynamic imports in protected modules and old entry point everywhere", () => {
  for (const directory of [RULES, COMPATIBILITY]) {
    assertPolicyViolation('const value = import(target);', resolve(directory, "example.js"));
  }
  for (const directory of [PRESENTATION, RENDER]) {
    for (const text of [
      'import { value } from "../rules/reference.js";',
      'export * from "../rules/reference.js";',
      'const value = import("../rules/reference.js");',
    ]) assertPolicyViolation(text, resolve(directory, "example.js"));
  }
});

test("layer gate allows comments, neutral input matching and presentation consuming rules", () => {
  assert.deepEqual(scanModule('// import x from "../presentation/ru.js";\nconst x = "Активна";',
    resolve(COMPATIBILITY, "example.js")), []);
  assert.deepEqual(scanModule('import { x } from "../compatibility/rule-inputs.js";',
    resolve(RULES, "example.js")), []);
  assert.deepEqual(scanModule('import { x } from "../rules/core.js";',
    resolve(PRESENTATION, "example.js")), []);
  assert.deepEqual(scanModule('import { x } from "../presentation-extra/example.js";',
    resolve(RULES, "example.js")), []);
});

test("rules modules do not import or re-export presentation/render", () => {
  const files = javascriptFiles(RULES);
  assert.ok(files.length > 0);
  for (const path of files) assert.deepEqual(scanModule(readFileSync(path, "utf8"), path), [], path);
});

test("compatibility modules do not send rules back into presentation/render", () => {
  const files = javascriptFiles(COMPATIBILITY);
  assert.ok(files.length > 0);
  for (const path of files) assert.deepEqual(scanModule(readFileSync(path, "utf8"), path), [], path);
});

test("the retired rules/reference entry point has been removed", () => {
  assert.equal(existsSync(RETIRED_REFERENCE), false);
});

test("production modules have no imports or re-exports of the retired entry point", () => {
  const files = javascriptFiles(SCRIPTS);
  assert.ok(files.length > 0);
  for (const path of files) assert.deepEqual(scanModule(readFileSync(path, "utf8"), path), [], path);
});
