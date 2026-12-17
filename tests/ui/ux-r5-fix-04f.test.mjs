import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const css = fs.readFileSync("styles/sara-ux-v12.css", "utf8");
const prefix = "body.sara-ux.sara-ux.sara-ux.sx-v11.sx-v12 ";

function parseRuleBlocks(source) {
  const blocks = [];
  let index = 0;
  while (index < source.length) {
    const brace = source.indexOf("{", index);
    if (brace === -1) break;
    let depth = 1;
    let end = brace + 1;
    while (end < source.length && depth > 0) {
      if (source[end] === "{") depth += 1;
      if (source[end] === "}") depth -= 1;
      end += 1;
    }
    const prelude = source.slice(index, brace).trim();
    const body = source.slice(brace + 1, end - 1).trim();
    blocks.push({ prelude, body });
    index = end;
  }
  return blocks;
}

function findBlocks(expectedSelectors) {
  const expected = new Set(expectedSelectors);
  return parseRuleBlocks(css).filter(({ prelude }) => {
    const selectors = prelude.split(",").map((selector) => {
      const trimmed = selector.trim();
      return trimmed.startsWith(prefix) ? trimmed.slice(prefix.length) : trimmed;
    });
    return selectors.length === expected.size &&
      new Set(selectors).size === expected.size &&
      selectors.every((selector) => expected.has(selector));
  });
}

test("source guard: Sara header hides sigil and wraps name", () => {
  const sigil = findBlocks([".topbar .brand > .sigil"]);
  assert.equal(sigil.length, 1);
  assert.match(sigil[0].body, /display:\s*none/);

  const nameDiv = findBlocks([".topbar .brand > div:not(.sigil)"]);
  assert.equal(nameDiv.length, 1);
  assert.match(nameDiv[0].body, /display:\s*contents/);

  const broadNameDiv = findBlocks([".topbar .brand > div"]);
  assert.equal(broadNameDiv.length, 0);

  const name = findBlocks([".topbar #heroName"]);
  assert.equal(name.length, 1);
  assert.match(name[0].body, /white-space:\s*normal/);
  assert.match(name[0].body, /overflow-wrap:\s*anywhere/);
  assert.match(name[0].body, /text-overflow:\s*clip/);
  assert.match(name[0].body, /-webkit-line-clamp:\s*2/);
});

test("source guard: compact and scene resource cards use the requested grid", () => {
  const primary = findBlocks([
    ".sara-hud--scene .sara-hud__primary",
    ".sara-hud--task .sara-hud__primary",
  ]);
  assert.equal(primary.length, 1);
  assert.match(primary[0].body, /display:\s*grid/);
  assert.match(primary[0].body, /grid-template-columns:\s*minmax\(0,\s*1fr\)/);

  const resources = findBlocks([
    ".sara-hud--scene .sara-hud__resource",
    ".sara-hud--task .sara-hud__resource",
  ]);
  assert.equal(resources.length, 1);
  assert.match(resources[0].body, /display:\s*grid/);
  assert.match(resources[0].body, /grid-template-columns:\s*minmax\(0,\s*1fr\)\s*auto/);
  assert.match(resources[0].body, /min-width:\s*0/);

  const scenePadding = findBlocks([".sara-hud--scene .sara-hud__resource"]);
  assert.equal(scenePadding.length, 1);
  assert.match(scenePadding[0].body, /padding:\s*12px/);

  const compactPadding = findBlocks([
    ".sara-hud--task .sara-hud__resource",
    ".sara-hud--compact .sara-hud__resource",
  ]);
  assert.equal(compactPadding.length, 1);
  assert.match(compactPadding[0].body, /padding:\s*8px/);

  const sceneIndex = parseRuleBlocks(css).findIndex(({ prelude }) =>
    prelude.includes(".sara-hud--scene .sara-hud__resource") &&
    !prelude.includes(".sara-hud--task"));
  const compactIndex = parseRuleBlocks(css).findIndex(({ prelude }) =>
    prelude.includes(".sara-hud--task .sara-hud__resource") &&
    prelude.includes(".sara-hud--compact .sara-hud__resource"));
  assert.ok(compactIndex > sceneIndex);
});

test("source guard: HUD headings, tracks, invalid and quick actions", () => {
  const heading = findBlocks([
    ".sara-hud--scene .sara-hud__resource-heading",
    ".sara-hud--task .sara-hud__resource-heading",
  ]);
  assert.equal(heading.length, 1);
  assert.match(heading[0].body, /display:\s*flex/);
  assert.doesNotMatch(heading[0].body, /display:\s*contents/);

  const headingLabels = findBlocks([
    ".sara-hud--scene .sara-hud__resource-heading > span:not(.sara-hud__temp)",
    ".sara-hud--task .sara-hud__resource-heading > span:not(.sara-hud__temp)",
  ]);
  assert.equal(headingLabels.length, 1);
  assert.match(headingLabels[0].body, /position:\s*static/);
  assert.match(headingLabels[0].body, /font-size:\s*12px/);

  const track = findBlocks([
    ".sara-hud--scene .sara-hud__track",
    ".sara-hud--task .sara-hud__track",
  ]);
  assert.equal(track.length, 1);
  assert.match(track[0].body, /width:\s*100%/);
  assert.match(track[0].body, /min-width:\s*0/);
  assert.match(track[0].body, /flex:\s*none/);
  assert.doesNotMatch(track[0].body, /flex:\s*1/);

  const invalid = findBlocks([".sara-hud__invalid"]);
  assert.equal(invalid.length, 1);
  assert.match(invalid[0].body, /grid-column:\s*1\s*\/\s*-1/);

  const quickActions = findBlocks([".sara-hud__resource .sara-quick-actions"]);
  assert.equal(quickActions.length, 1);
  assert.match(quickActions[0].body, /display:\s*flex/);
  assert.match(quickActions[0].body, /width:\s*auto/);
  assert.match(quickActions[0].body, /grid-column:\s*2/);
  assert.match(quickActions[0].body, /grid-row:\s*1/);
});

test("source guard: HUD plus-minus labels and button sizes", () => {
  const span = findBlocks([".sara-hud__resource .qbtn span"]);
  assert.equal(span.length, 1);
  assert.match(span[0].body, /display:\s*none/);

  const qbtn = findBlocks([
    ".sara-hud__resource .qbtn",
    ".sara-hud__resource .qbtn.dmg",
    ".sara-hud__resource .qbtn.heal",
  ]);
  assert.equal(qbtn.length, 1);
  assert.match(qbtn[0].body, /width:\s*44px/);
  assert.match(qbtn[0].body, /min-width:\s*44px/);
  assert.match(qbtn[0].body, /height:\s*44px/);
  assert.match(qbtn[0].body, /min-height:\s*44px/);
  assert.match(qbtn[0].body, /flex:\s*none/);
  assert.match(qbtn[0].body, /display:\s*inline-flex/);
  assert.match(qbtn[0].body, /justify-content:\s*center/);
});

test("source guard: no forbidden important, header HUD rules or sticky HUD", () => {
  for (const block of parseRuleBlocks(css)) {
    if (/!important/.test(block.body)) {
      assert.ok(
        block.prelude.split(",").map((selector) => selector.trim()).every((selector) =>
          selector.endsWith("[hidden]")),
        `Unexpected !important block: ${block.prelude}`,
      );
    }
  }

  const f03Blocks = [
    findBlocks([".sara-hud--scene .sara-hud__primary", ".sara-hud--task .sara-hud__primary"]),
    findBlocks([".sara-hud--scene .sara-hud__resource", ".sara-hud--task .sara-hud__resource"]),
    findBlocks([".sara-hud--scene .sara-hud__track", ".sara-hud--task .sara-hud__track"]),
  ];
  for (const blocks of f03Blocks) {
    for (const block of blocks) assert.doesNotMatch(block.prelude, /\.sara-hud--header/);
  }

  const sticky = findBlocks(["[data-sara-hud]"]);
  assert.equal(sticky.length, 1);
  assert.match(sticky[0].body, /position:\s*static/);
});
