import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const exists = (file) => fs.existsSync(file);
const read = (file) => fs.readFileSync(file, "utf8");

test("PERF-ASSETS-01: runtime fonts use pinned subset WOFF2 files", () => {
  const fonts = [
    "CormorantGaramond-500.woff2",
    "CormorantGaramond-600.woff2",
    "CormorantGaramond-700.woff2",
    "Inter-400.woff2",
    "Inter-500.woff2",
    "Inter-600.woff2",
    "Inter-700.woff2"
  ];

  for (const font of fonts) assert.equal(exists(`assets/fonts/${font}`), true, font);

  const css = read("styles/fonts.css");
  assert.doesNotMatch(css, /\.ttf\b/, "TTF files must not remain runtime font sources");
  for (const font of fonts) assert.ok(css.includes(font), `fonts.css references ${font}`);
  assert.equal((css.match(/format\("woff2"\)/g) ?? []).length, fonts.length);

  const prepare = read("tools/prepare-web.mjs");
  assert.doesNotMatch(prepare, /(?:CormorantGaramond|Inter)-\d+\.ttf/, "prepare-web.mjs must not copy runtime TTF files");
  for (const font of fonts) assert.ok(prepare.includes(`assets/fonts/${font}`), `prepare-web.mjs references ${font}`);
});

test("PERF-ASSETS-02: portrait poster uses WebP and MP4 remains referenced", () => {
  assert.equal(exists("assets/portrait.mp4"), true);
  assert.equal(exists("assets/portrait.webp"), true);
  assert.equal(exists("assets/portrait.png"), false);

  const character = read("data/character.js");
  assert.ok(character.includes('src: "./assets/portrait.mp4"'));
  assert.ok(character.includes('poster: "./assets/portrait.webp"'));
  assert.doesNotMatch(character, /portrait\.png/, "character poster must not reference PNG");

  const prepare = read("tools/prepare-web.mjs");
  assert.ok(prepare.includes("assets/portrait.mp4"));
  assert.ok(prepare.includes("assets/portrait.webp"));
  assert.doesNotMatch(prepare, /assets\/portrait\.png/, "prepare-web.mjs must not copy the PNG poster");
});

test("PERF-ASSETS-03: web icons are declared and present", () => {
  const icons = [
    "assets/favicon-32x32.png",
    "assets/apple-touch-icon.png",
    "assets/icon-192.png",
    "assets/icon-512.png"
  ];

  for (const icon of icons) assert.equal(exists(icon), true, icon);

  const html = read("index.html");
  for (const icon of icons) assert.ok(html.includes(`./${icon}`), `index.html references ${icon}`);
});
