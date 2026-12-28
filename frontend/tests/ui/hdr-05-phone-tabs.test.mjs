import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync("styles/sara-ux-v12.css", "utf8").replace(/\r\n/g, "\n");
const PFX = "body.sara-ux.sara-ux.sara-ux.sx-v11.sx-v12";
const BEGIN = "/* HDR-05-BEGIN";
const END = "/* HDR-05-END */";

test("HDR-05: phone bottom tabs shrink their labels inside a 699px portrait media block", () => {
  const start = css.indexOf(BEGIN);
  const end = css.indexOf(END);
  assert.ok(start >= 0 && end > start, "HDR-05 block is missing in sara-ux-v12.css");
  assert.equal(css.split(BEGIN).length, 2, "exactly one HDR-05 block");
  const block = css.slice(start, end);
  assert.match(block, /@media \(max-width: 699px\) and \(orientation: portrait\) \{/);
  assert.ok(block.includes(`${PFX} .app-layout > .content > nav.tabs .tab-btn {`));
  assert.match(block, /\.tab-btn \{\s*min-width: 0;\s*padding-inline: 0;\s*\}/);
  const label = block.match(/\.tab-btn \.tab-btn__label \{([^}]*)\}/);
  assert.ok(label, "label rule");
  const size = label[1].match(/font-size:\s*([\d.]+)px;/);
  assert.ok(size, "label font-size in px");
  assert.ok([10, 10.5].includes(Number(size[1])), `label font-size ${size[1]}px is 10px or 10.5px`);
  assert.match(label[1], /letter-spacing:\s*\.02em;/);
});

test("HDR-05: the base portrait label rule stays at 12px and comes before the phone block", () => {
  const rule = `${PFX} .content > nav.tabs .tab-btn__label {\n  font-size: 12px;\n  font-weight: 600;\n  line-height: 1.1;\n}`;
  assert.equal(css.split(rule).length, 2, "base label rule present once");
  assert.ok(css.indexOf(rule) < css.indexOf(BEGIN), "the phone block follows the base rule");
});
