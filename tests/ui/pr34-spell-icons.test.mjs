import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (path) => {
  assert.ok(existsSync(path), `missing file: ${path}`);
  return readFileSync(path, "utf8").replace(/\r\n/g, "\n").replace(/\/\*[\s\S]*?\*\//g, "");
};

function splitTop(list) {
  const parts = [];
  let depth = 0;
  let current = "";
  for (const char of list) {
    if (char === "(" || char === "[") depth += 1;
    if (char === ")" || char === "]") depth -= 1;
    if (char === "," && depth === 0) {
      parts.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function specificity(selector) {
  let ids = 0;
  let classes = 0;
  let elements = 0;
  let rest = selector;
  for (const match of [...rest.matchAll(/:(?:is|not|has)\(([^()]*)\)/g)]) {
    const best = splitTop(match[1]).map(specificity).sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]).at(-1) ?? [0, 0, 0];
    ids += best[0];
    classes += best[1];
    elements += best[2];
  }
  rest = rest.replace(/:(?:is|not|has)\([^()]*\)/g, "");
  ids += (rest.match(/#[\w-]+/g) ?? []).length;
  classes += (rest.match(/\.[\w-]+|\[[^\]]+\]|:(?!:)[\w-]+/g) ?? []).length;
  rest = rest.replace(/#[\w-]+|\.[\w-]+|\[[^\]]+\]|::?[\w-]+(?:\([^)]*\))?/g, " ");
  elements += (rest.match(/[A-Za-z][\w-]*/g) ?? []).length;
  return [ids, classes, elements];
}

function compare(left, right) {
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) return left[index] - right[index];
  }
  return 0;
}

function rules(css) {
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({
    selectors: splitTop(match[1].trim()),
    body: match[2],
  }));
}

function strongest(entries) {
  return entries.map((selector) => specificity(selector)).sort(compare).at(-1);
}

test("the specificity helper ranks ids above classes and takes the strongest :is argument", () => {
  assert.deepEqual(specificity("#a .b"), [1, 1, 0]);
  assert.deepEqual(specificity("body.x.y .z"), [0, 3, 1]);
  assert.deepEqual(specificity(":is(#a, #b) .c"), [1, 1, 0]);
  assert.ok(compare([1, 11, 1], [1, 10, 1]) > 0);
  assert.ok(compare([0, 20, 0], [1, 0, 0]) < 0);
});

test("spell icon sprite: the V12 rule outranks every rule that clears background images in spell cards", () => {
  const v12 = rules(read("styles/sara-ux-v12.css"));
  const restoring = v12.filter((rule) =>
    /background-image:\s*url\("\.\.\/assets\/relics\.webp"\)/.test(rule.body)
    && rule.selectors.some((selector) => selector.includes(".spell-card > .relic-icon")));
  assert.ok(restoring.length > 0, "V12 has no rule that restores the relics sprite inside spell cards");
  const restoringSelectors = restoring.flatMap((rule) => rule.selectors);
  for (const name of ["sara-ux-codex.css", "sara-ux-grimoire.css", "sara-ux-v12.css"]) {
    for (const rule of rules(read(`styles/${name}`))) {
      if (!/background(?:-image)?:\s*none/.test(rule.body)) continue;
      for (const selector of rule.selectors.filter((entry) => /\.spell-card\s+\*/.test(entry))) {
        const clearing = specificity(selector);
        for (const own of restoringSelectors) {
          assert.ok(compare(specificity(own), clearing) > 0, `${own} does not outrank ${selector} in ${name}`);
        }
      }
    }
  }
});

test("spell card header: the V12 box rule outranks every display: contents rule on it", () => {
  const v12 = rules(read("styles/sara-ux-v12.css"));
  const boxes = v12.filter((rule) =>
    rule.selectors.some((selector) => selector.includes(".spell-card > .spell-card-header"))
    && /display:\s*block;/.test(rule.body));
  assert.ok(boxes.length > 0, "V12 has no box rule for the spell card header");
  for (const box of boxes) {
    assert.match(box.body, /padding-left:\s*68px;/);
    assert.match(box.body, /min-height:\s*52px;/);
    assert.match(box.body, /flex:\s*1 1 100%;/);
  }
  const own = strongest(boxes.flatMap((box) => box.selectors));
  let checked = 0;
  for (const name of ["sara-ux-codex.css", "sara-ux-grimoire.css"]) {
    for (const rule of rules(read(`styles/${name}`))) {
      if (!/display:\s*contents;/.test(rule.body)) continue;
      for (const selector of rule.selectors.filter((entry) => entry.includes("spell-card-header"))) {
        checked += 1;
        assert.ok(compare(own, specificity(selector)) > 0, `box rule does not outrank ${selector} in ${name}`);
      }
    }
  }
  assert.ok(checked > 0, "no display: contents rule on the spell card header found");
});

test("the box rules stay limited to the Magic and Spell book panels", () => {
  const css = read("styles/sara-ux-v12.css");
  for (const rule of rules(css)) {
    if (!rule.selectors.some((selector) => selector.includes(".spell-card > .spell-card-header"))) continue;
    for (const selector of rule.selectors) {
      assert.ok(selector.includes(":is(#spellsPanel, #spellLibraryPanel)"), selector);
    }
  }
});
