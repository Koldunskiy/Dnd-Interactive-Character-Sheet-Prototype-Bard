import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");

async function read(name) {
  return readFile(resolve(root, name), "utf8");
}

test("Sara v11 foundation copies the 24 ICN names and exports a strict icon helper", async () => {
  const template = await read("design/sara-unified-template-v11.html");
  const match = template.match(/const ICN=(\{[\s\S]*?\});/);
  assert.ok(match, "ICN constant is missing");
  const reference = JSON.parse(match[1]);
  const expectedNames = [
    "heart", "ki", "shield", "fist", "wind", "react", "d20", "user", "swords",
    "bag", "scroll", "cam", "dots", "check", "moon", "log", "flag", "drop",
    "wrench", "save", "timer", "close", "plus", "minus",
  ];
  assert.deepEqual(Object.keys(reference), expectedNames);
  assert.equal(Object.keys(reference).length, 24);

  const { ICON_PATHS, ICON_NAMES, icon } = await import("../../scripts/render/icons.js");
  assert.deepEqual(ICON_PATHS, reference);
  assert.equal(ICON_NAMES.length, 24);
  assert.deepEqual([...ICON_NAMES], expectedNames);

  const heart = icon("heart");
  assert.match(heart, /<path/);
  assert.doesNotMatch(heart, /undefined/);
  assert.match(icon("heart", { size: "lg" }), /i--lg/);
  assert.throws(() => icon("unknown"), /Unknown icon/);
  assert.throws(() => icon("heart", { size: "xl" }), /Unknown icon size/);
  assert.throws(() => icon("heart", { className: "bad!" }), /Invalid icon className/);
});

test("Sara v11 foundation adds icon masks, motion, stylesheet order, and tokens", async () => {
  const iconsCss = await read("styles/sara-ux-icons.css");
  const motionCss = await read("styles/sara-ux-motion.css");
  const html = await read("index.html");
  const tokens = await read("styles/tokens.css");
  const bridge = await read("styles/sara-ux-bridge.css");
  const app = await read("scripts/app.js");

  const names = [
    "heart", "ki", "shield", "fist", "wind", "react", "d20", "user", "swords",
    "bag", "scroll", "cam", "dots", "check", "moon", "log", "flag", "drop",
    "wrench", "save", "timer", "close", "plus", "minus",
  ];
  for (const name of names) {
    assert.match(iconsCss, new RegExp(`\\[data-ic="${name}"\\]::before`));
  }

  for (const name of ["rise", "up", "fade", "pulse", "flash", "pop", "selpop", "ind", "toast"]) {
    assert.match(motionCss, new RegExp(`@keyframes sx-${name}\\b`));
  }
  assert.match(motionCss, /prefers-reduced-motion:\s*reduce/);

  const workspaceIndex = html.indexOf('styles/sara-ux-workspace.css');
  const foundationFiles = [
    "styles/sara-ux-icons.css",
    "styles/sara-ux-motion.css",
    "styles/sara-ux-v11-combat.css",
    "styles/sara-ux-v11-profile.css",
    "styles/sara-ux-v11-attack.css",
    "styles/sara-ux-v11-commands.css",
    "styles/sara-ux-v11-tabs.css",
  ];
  let previousIndex = workspaceIndex;
  assert.ok(workspaceIndex >= 0);
  for (const file of foundationFiles) {
    const index = html.indexOf(file);
    assert.ok(index > previousIndex, `${file} is not in required order`);
    previousIndex = index;
  }

  for (const token of ["--hp:", "--ki:", "--ease-out:", "--t-fast:", "--t-med:", "--t-slow:"]) {
    assert.match(tokens, new RegExp(token));
  }
  for (const token of ["--sx-hp:var\\(--hp\\)", "--sx-ki:var\\(--ki\\)", "--sx-ease:var\\(--ease-out\\)", "--sx-t1:var\\(--t-fast\\)", "--sx-t2:var\\(--t-med\\)", "--sx-t3:var\\(--t-slow\\)"]) {
    assert.match(bridge, new RegExp(token));
  }

  const syncMatch = app.match(/function syncSaraUxClass\(\)\s*\{([\s\S]*?)\n\}/);
  assert.ok(syncMatch, "syncSaraUxClass is missing");
  assert.match(syncMatch[1], /classList\.toggle\("sara-ux", Boolean\(page\).*page\.dataset\.characterId === "sara-velaris"\)/);
  assert.match(syncMatch[1], /classList\.toggle\("sx-v11", Boolean\(page\).*page\.dataset\.characterId === "sara-velaris"\)/);
});
