import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (file) => fs.readFileSync(file, "utf8");
const FACES = [
  "CormorantGaramond-500",
  "CormorantGaramond-600",
  "CormorantGaramond-700",
  "Inter-400",
  "Inter-500",
  "Inter-600",
  "Inter-700"
];

test("PERF-A: fonts.css serves subset woff2 only and every face file is valid and small", () => {
  const css = read("styles/fonts.css");
  assert.doesNotMatch(css, /\.ttf/);
  assert.equal((css.match(/@font-face/g) ?? []).length, 7);
  for (const face of FACES) {
    assert.match(css, new RegExp(`url\\("\\.\\./assets/fonts/${face}\\.woff2"\\) format\\("woff2"\\)`), face);
    const bytes = fs.readFileSync(`assets/fonts/${face}.woff2`);
    assert.equal(bytes.subarray(0, 4).toString("latin1"), "wOF2", face);
    assert.ok(bytes.length > 5000 && bytes.length <= 120000, `${face}.woff2 is ${bytes.length} bytes`);
  }
});

test("PERF-A: source TTF files stay for the Python print generators", () => {
  for (const face of FACES) {
    assert.equal(fs.existsSync(`assets/fonts/${face}.ttf`), true, face);
  }
});

test("PERF-A: the web build copies woff2 faces and licenses, not TTF", () => {
  const prepare = read("tools/prepare-web.mjs");
  for (const face of FACES) {
    assert.ok(prepare.includes(`"assets/fonts/${face}.woff2"`), face);
    assert.equal(prepare.includes(`"assets/fonts/${face}.ttf"`), false, face);
  }
  assert.ok(prepare.includes('"assets/fonts/OFL-Cormorant-Garamond.txt"'));
  assert.ok(prepare.includes('"assets/fonts/OFL-Inter.txt"'));
});

test("PERF-A: site icons are sized PNG files linked from index.html and the web build", () => {
  const html = read("index.html");
  assert.ok(html.includes('rel="icon" type="image/png" sizes="32x32" href="./bardfav-32.png"'));
  assert.ok(html.includes('rel="apple-touch-icon" href="./bardfav-192.png"'));
  const signature = "89504e470d0a1a0a";
  for (const [file, limit] of [["bardfav-32.png", 8000], ["bardfav-192.png", 80000]]) {
    const bytes = fs.readFileSync(file);
    assert.equal(bytes.subarray(0, 8).toString("hex"), signature, file);
    assert.ok(bytes.length > 100 && bytes.length <= limit, `${file} is ${bytes.length} bytes`);
  }
  assert.equal(fs.existsSync("bardfav.png"), true);
  const prepare = read("tools/prepare-web.mjs");
  assert.ok(prepare.includes('"bardfav-32.png"'));
  assert.ok(prepare.includes('"bardfav-192.png"'));
  assert.equal(prepare.includes('"bardfav.png"'), false);
});

test("PERF-A: the Aurelia poster is a WebP file and the original PNG stays untouched", () => {
  const character = read("data/character.js");
  assert.ok(character.includes('poster: "./assets/portrait.webp"'));
  assert.ok(character.includes('src: "./assets/portrait.mp4"'));
  const bytes = fs.readFileSync("assets/portrait.webp");
  assert.equal(bytes.subarray(0, 4).toString("latin1"), "RIFF");
  assert.equal(bytes.subarray(8, 12).toString("latin1"), "WEBP");
  assert.ok(bytes.length > 1000 && bytes.length <= 500000, `portrait.webp is ${bytes.length} bytes`);
  assert.equal(fs.existsSync("assets/portrait.png"), true);
  const prepare = read("tools/prepare-web.mjs");
  assert.ok(prepare.includes('"assets/portrait.webp"'));
  assert.equal(prepare.includes('"assets/portrait.png"'), false);
});
