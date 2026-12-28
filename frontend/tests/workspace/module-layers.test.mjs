import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const workspaceDir = path.resolve(here, "../../scripts/workspace");

test("workspace module layers contain no cycles", () => {
  const files = fs.readdirSync(workspaceDir)
    .filter((name) => name.endsWith(".js"))
    .sort();
  const graph = new Map(files.map((name) => [name, new Set()]));

  for (const name of files) {
    const source = fs.readFileSync(path.join(workspaceDir, name), "utf8");
    if (name === "session-store.js") {
      const storeImports = [...source.matchAll(/from\s+"([^"]+)"/g)]
        .map((match) => match[1])
        .filter((specifier) => specifier.startsWith("."));
      assert.deepEqual(storeImports, [], "session-store.js must not import workspace modules");
    }

    for (const match of source.matchAll(/(?:from\s+|import\s*)["']([^"']+)["']/g)) {
      const specifier = match[1];
      if (!specifier.startsWith(".")) continue;
      const resolved = path.basename(path.resolve(workspaceDir, specifier));
      if (graph.has(resolved)) graph.get(name).add(resolved);
    }
  }

  const visiting = new Set();
  const visited = new Set();
  const visit = (name) => {
    if (visiting.has(name)) return name;
    if (visited.has(name)) return null;
    visiting.add(name);
    for (const dependency of graph.get(name)) {
      const cycle = visit(dependency);
      if (cycle) return cycle;
    }
    visiting.delete(name);
    visited.add(name);
    return null;
  };

  for (const name of files) {
    const cycle = visit(name);
    assert.equal(cycle, null, `workspace import cycle detected at ${cycle}`);
  }
});
