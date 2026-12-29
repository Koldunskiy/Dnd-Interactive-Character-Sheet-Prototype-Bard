import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const PFX = "body.sara-ux.sara-ux.sara-ux.sx-v11.sx-v12";

test("HDR-03: the Hero tab chapter has its own art rule", () => {
  const css = readFileSync("styles/sara-ux-v12.css", "utf8").replace(/\r\n/g, "\n");
  assert.ok(css.includes(`${PFX} .topbar[data-chapter="profile"] { --mast-art: url("../assets/chapters/profile.webp"); }`));
});

test("HDR-03: profile.webp is a real webp of a sensible size", () => {
  const bytes = readFileSync("assets/chapters/profile.webp");
  assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
  assert.equal(bytes.toString("ascii", 8, 12), "WEBP");
  assert.ok(bytes.length >= 20000 && bytes.length <= 130000, `size ${bytes.length}`);
});
