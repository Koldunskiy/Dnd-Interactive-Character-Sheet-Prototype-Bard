import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const PFX7 = "body.sara-ux.sara-ux.sara-ux.sara-ux.sara-ux.sara-ux.sara-ux.sx-v11.sx-v12";
const html = fs.readFileSync("index.html", "utf8");
const tokens = fs.readFileSync("styles/tokens.css", "utf8");
const raw = fs.readFileSync("styles/sara-ux-grimoire.css", "utf8");
const css = raw.replace(/\/\*[\s\S]*?\*\//g, "");
const links = [...html.matchAll(/<link rel="stylesheet" href="\.\/styles\/([^"]+)">/g)].map((match) => match[1]);

function blocks(source) {
  const list = [];
  for (const match of source.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    list.push({ selectors: match[1].split(",").map((entry) => entry.trim()), body: match[2] });
  }
  return list;
}

function rule(selector) {
  const merged = new Map();
  for (const block of blocks(css)) {
    if (!block.selectors.includes(selector)) continue;
    for (const part of block.body.split(/;(?![^(]*\))/)) {
      const index = part.indexOf(":");
      if (index > 0) merged.set(part.slice(0, index).trim(), part.slice(index + 1).trim().replace(/\s+/g, " "));
    }
  }
  assert.ok(merged.size > 0, `rule for "${selector}" is missing`);
  return merged;
}

test("UX-VIS-03: grimoire stylesheet sits right after codex and before v12; the last three links stay in order", () => {
  assert.equal(links.filter((name) => name === "sara-ux-grimoire.css").length, 1);
  const index = links.indexOf("sara-ux-grimoire.css");
  assert.equal(links[index - 1], "sara-ux-codex.css");
  assert.equal(links[index + 1], "sara-ux-v12.css");
  assert.deepEqual(links.slice(-3), ["sara-ux-v12.css", "sara-ux-rest.css", "sara-ux-responsive.css"]);
});

test("UX-VIS-03: grimoire stylesheet has no gradients, text shadows, important or colour literals outside data urls", () => {
  assert.ok(css.length > 2000);
  assert.doesNotMatch(css, /gradient\(/);
  assert.doesNotMatch(css, /!important/);
  assert.doesNotMatch(css, /text-shadow/);
  const withoutUrls = css.replace(/url\("[^"]*"\)/g, "url()");
  assert.doesNotMatch(withoutUrls, /#[0-9a-fA-F]{3,8}\b/);
  assert.doesNotMatch(withoutUrls, /https?:/);
});

test("UX-VIS-03: every selector carries the raised sara-ux prefix", () => {
  const allowed = [PFX7, ":root", "html:root"];
  let count = 0;
  for (const block of blocks(css)) {
    for (const selector of block.selectors) {
      count += 1;
      assert.ok(allowed.some((prefix) => selector === prefix || selector.startsWith(`${prefix} `) || selector.startsWith(`${prefix}::`) || selector.startsWith(`${prefix}[`)), selector);
    }
  }
  assert.ok(count > 40);
});

test("UX-VIS-03: corner diamonds use the accent of each theme from tokens.css", () => {
  const accentOf = (scope) => {
    const body = scope === "wine-gold" ? tokens.match(/:root\s*\{([\s\S]*?)\n\}/)[1] : tokens.match(new RegExp(`:root\\[data-theme="${scope}"\\]\\s*\\{([\\s\\S]*?)\\n\\}`))[1];
    return body.match(/--accent:\s*(#[0-9a-fA-F]{6})/)[1].toLowerCase().slice(1);
  };
  const diamonds = new Map();
  for (const match of css.matchAll(/(:root(?:\[data-theme="([a-z-]+)"\])?)\s*\{\s*--gm-diamond:\s*(url\("[^"]*"\))/g)) {
    diamonds.set(match[2] || "wine-gold", match[3].toLowerCase());
  }
  assert.deepEqual([...diamonds.keys()].sort(), ["steel-brass", "teal-slate", "wine-gold"]);
  for (const [theme, url] of diamonds) assert.ok(url.includes(`%23${accentOf(theme)}`), theme);
});

test("UX-VIS-03: background pattern layers are fixed, behind content, inert and tinted by the theme accent", () => {
  for (const selector of [`${PFX7}::before`, `${PFX7}::after`]) {
    const declarations = rule(selector);
    assert.equal(declarations.get("z-index"), "-1");
    assert.equal(declarations.get("position"), "fixed");
    assert.equal(declarations.get("pointer-events"), "none");
  }
  const shared = rule(`${PFX7}::before`);
  assert.equal(shared.get("background-color"), "var(--accent)");
  assert.equal(shared.get("mask-image"), "var(--gm-lattice)");
  assert.equal(rule(`${PFX7}::after`).get("mask-image"), "var(--gm-arcane)");
  for (const name of ["--gm-lattice", "--gm-arcane", "--gm-towers", "--gm-diamond"]) assert.match(css, new RegExp(`${name}:\\s*url\\("data:image/svg\\+xml,`));
  for (const selector of [PFX7, `${PFX7} .page`, `${PFX7} .tab-panel`]) assert.equal(rule(selector).get("background"), "transparent");
});

test("UX-VIS-03: layers are told apart by frame, recess and shadow with the 12/8/4 radius scale", () => {
  const plaque = rule(`${PFX7} .panel-section`);
  assert.equal(plaque.get("border-radius"), "10px");
  assert.match(plaque.get("box-shadow"), /inset 0 0 0 3px var\(--sx-card\)/);
  assert.match(plaque.get("background-image"), /var\(--gm-diamond\)/);
  assert.equal(rule(`${PFX7} .hero-stat-card`).get("border-radius"), "8px");
  const well = rule(`${PFX7} .profile-skill-group`);
  assert.equal(well.get("border-radius"), "8px");
  assert.match(well.get("box-shadow"), /^inset 0 2px 6px/);
  assert.equal(rule(`${PFX7} #profilePanel .profile-skill-group`).get("border-radius"), "8px");
  assert.equal(rule(`${PFX7} .profile-skill-card`).get("border-radius"), "8px");
  assert.equal(rule(`${PFX7} .spell-card`).get("border-radius"), "12px");
  assert.equal(rule(`${PFX7} .btn`).get("border-radius"), "8px");
  assert.equal(rule(`${PFX7} #spellsPanel .spell-card .spell-apply-btn`).get("border-radius"), "8px");
  assert.equal(rule(`${PFX7} .tag`).get("border-radius"), "4px");
});

test("UX-VIS-03: header towers stay inside the topbar stacking context without clipping dropdowns", () => {
  const topbar = rule(`${PFX7} .topbar.card`);
  for (const forbidden of ["overflow", "isolation", "position", "top", "z-index", "transform", "filter"]) assert.equal(topbar.has(forbidden), false, forbidden);
  assert.equal(topbar.get("padding-bottom"), "46px");
  const towers = rule(`${PFX7} .topbar.card::after`);
  assert.equal(towers.get("z-index"), "-1");
  assert.equal(towers.get("pointer-events"), "none");
  assert.equal(towers.get("mask-image"), "var(--gm-towers)");
  assert.doesNotMatch(css, /\.topbar[^{}]*\{[^}]*overflow\s*:\s*hidden/);
});
