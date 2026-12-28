import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { sara } from "../../data/sara.js";
import { edvin } from "../../data/edvin.js";
import { getCharacterDescriptor } from "../../scripts/characters.js";

const read = (file) => fs.readFileSync(file, "utf8");

const HEROES = [
  {
    key: "sara",
    id: "sara-velaris",
    character: sara,
    original: "assets/portrait-sara.jpg",
    originalSignature: "ffd8ff",
    alt: "Анимированный портрет Сары Веларис",
  },
  {
    key: "edvin",
    id: "edvin-kholt",
    character: edvin,
    original: "assets/portrait-edvin.png",
    originalSignature: "89504e470d0a1a0a",
    alt: "Анимированный портрет Эдвина Хольта",
  },
];

for (const hero of HEROES) {
  test(`UI-PORT-01: ${hero.key} profile.media points to the video and its poster`, () => {
    assert.deepEqual(hero.character.profile.media, {
      type: "video",
      src: `./assets/portrait-${hero.key}.mp4`,
      poster: `./assets/portrait-${hero.key}.webp`,
      alt: hero.alt,
    });
  });

  test(`UI-PORT-01: ${hero.key} descriptor defaults expose the same media to the picker card`, () => {
    const descriptor = getCharacterDescriptor(hero.id);
    assert.ok(descriptor, hero.id);
    assert.deepEqual(descriptor.defaults.profile.media, hero.character.profile.media);
  });

  test(`UI-PORT-01: ${hero.key} poster is a small WebP file`, () => {
    const bytes = fs.readFileSync(`assets/portrait-${hero.key}.webp`);
    assert.equal(bytes.subarray(0, 4).toString("latin1"), "RIFF");
    assert.equal(bytes.subarray(8, 12).toString("latin1"), "WEBP");
    assert.ok(bytes.length > 1000 && bytes.length <= 500000, `${hero.key} webp is ${bytes.length} bytes`);
  });

  test(`UI-PORT-01: ${hero.key} video is a small MP4 with the index at the start`, () => {
    const bytes = fs.readFileSync(`assets/portrait-${hero.key}.mp4`);
    assert.equal(bytes.subarray(4, 8).toString("latin1"), "ftyp");
    assert.ok(bytes.length > 10000 && bytes.length <= 500000, `${hero.key} mp4 is ${bytes.length} bytes`);
    const moov = bytes.indexOf("moov");
    const mdat = bytes.indexOf("mdat");
    assert.ok(moov > 0 && mdat > 0 && moov < mdat, `${hero.key} mp4 is not faststart`);
  });

  test(`UI-PORT-01: ${hero.key} original image stays in the repository`, () => {
    const bytes = fs.readFileSync(hero.original);
    assert.equal(bytes.subarray(0, hero.originalSignature.length / 2).toString("hex"), hero.originalSignature);
  });

  test(`UI-PORT-01: web build copies the ${hero.key} video and poster but not the original`, () => {
    const prepare = read("tools/prepare-web.mjs");
    assert.ok(prepare.includes(`"assets/portrait-${hero.key}.mp4"`));
    assert.ok(prepare.includes(`"assets/portrait-${hero.key}.webp"`));
    assert.equal(prepare.includes(`"${hero.original}"`), false);
  });
}
