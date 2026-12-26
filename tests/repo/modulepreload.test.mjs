import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { BEGIN, END, collectStaticGraph, renderBlock, updateIndex } from "../../tools/gen-modulepreload.mjs";

const ENTRY_TAG = '<script type="module" src="./scripts/app.js"></script>';

test("PERF-B: index.html preloads exactly the static module graph of scripts/app.js", () => {
  const html = fs.readFileSync("index.html", "utf8");
  const expected = collectStaticGraph();
  const listed = [...html.matchAll(/<link rel="modulepreload" href="\.\/([^"]+)">/g)].map((match) => match[1]);
  assert.ok(expected.length > 100, `graph size ${expected.length}`);
  assert.equal(new Set(listed).size, listed.length, "no duplicate preload links");
  assert.deepEqual([...listed].sort(), expected);
  for (const file of listed) assert.equal(fs.existsSync(file), true, file);
});

test("PERF-B: the generated block is current and sits before the entry script", () => {
  const html = fs.readFileSync("index.html", "utf8");
  assert.equal(updateIndex(html, renderBlock(collectStaticGraph())), html);
  const begin = html.indexOf(BEGIN);
  const end = html.indexOf(END);
  const entry = html.indexOf(ENTRY_TAG);
  assert.ok(begin > 0 && end > begin && entry > end, "block order");
  assert.equal(html.includes('rel="modulepreload" href="./scripts/app.js"'), false, "entry module is not preloaded twice");
  assert.equal((html.match(/<script type="module"/g) ?? []).length, 1);
});
