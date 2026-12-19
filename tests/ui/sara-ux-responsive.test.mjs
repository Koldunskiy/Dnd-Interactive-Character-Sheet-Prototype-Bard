import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { parseRuleBlocks } from "../helpers/css-blocks.mjs";

const FILE = "styles/sara-ux-responsive.css";
const PFX = "body.sara-ux.sara-ux.sara-ux.sx-v11.sx-v12";
const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const source = stripComments(fs.readFileSync(FILE, "utf8"));
const topBlocks = parseRuleBlocks(source);

const MQ = Object.freeze({
  wide: "(min-width: 700px) and (min-height: 501px)",
  tablet: "(min-width: 700px) and (max-width: 1099px) and (min-height: 501px)",
  desktop: "(min-width: 1100px) and (min-height: 501px)",
  land: "(orientation: landscape) and (max-height: 500px)",
  land2: "(orientation: landscape) and (max-height: 500px) and (min-width: 760px)",
  fine: "(min-width: 700px) and (pointer: fine) and (hover: hover)",
});

function matches(query, viewport) {
  return [...query.matchAll(/\(([a-z-]+)\s*:\s*(\d+|[a-z]+)(?:px)?\)/g)].every(([, feature, raw]) => {
    const number = Number(raw);
    switch (feature) {
      case "min-width": return viewport.w >= number;
      case "max-width": return viewport.w <= number;
      case "min-height": return viewport.h >= number;
      case "max-height": return viewport.h <= number;
      case "orientation": return (viewport.w >= viewport.h ? "landscape" : "portrait") === raw;
      case "pointer": return viewport.pointer === raw;
      case "hover": return viewport.hover === raw;
      default: throw new Error(`Unsupported media feature: ${feature}`);
    }
  });
}

function declarations(body) {
  const map = new Map();
  for (const part of body.split(";")) {
    const index = part.indexOf(":");
    if (index < 0) continue;
    map.set(part.slice(0, index).trim(), part.slice(index + 1).trim().replace(/\s+/g, " "));
  }
  return map;
}

function rulesOf(key) {
  const blocks = topBlocks.filter((block) => block.prelude === `@media ${MQ[key]}`);
  assert.equal(blocks.length, 1, `exactly one @media block for ${key}`);
  return parseRuleBlocks(blocks[0].body).map(({ prelude, body }) => ({
    selectors: prelude.split(",").map((selector) => selector.trim()),
    decl: declarations(body),
  }));
}

function ruleFor(key, selector) {
  const full = selector === "" ? PFX : `${PFX} ${selector}`;
  const merged = new Map();
  for (const rule of rulesOf(key)) {
    if (rule.selectors.includes(full)) for (const [name, value] of rule.decl) merged.set(name, value);
  }
  assert.ok(merged.size > 0, `${key}: rule for "${full}" is missing`);
  return merged;
}

test("UX-RESP-01: responsive file is linked last and contains only allowed media blocks", () => {
  const html = fs.readFileSync("index.html", "utf8");
  const links = [...html.matchAll(/<link rel="stylesheet" href="\.\/styles\/([^"]+)">/g)].map((match) => match[1]);
  assert.equal(links.at(-1), "sara-ux-responsive.css");
  assert.equal(links.filter((name) => name === "sara-ux-responsive.css").length, 1);
  assert.ok(links.indexOf("sara-ux-v12.css") >= 0 && links.indexOf("sara-ux-v12.css") < links.length - 1);

  const allowed = new Set(Object.values(MQ).map((query) => `@media ${query}`));
  assert.equal(topBlocks.length, Object.keys(MQ).length);
  for (const block of topBlocks) assert.ok(allowed.has(block.prelude), `unexpected top-level block: ${block.prelude}`);
  assert.doesNotMatch(source, /!important/);
  assert.doesNotMatch(source, /:\s*[^;{}]*#[0-9a-fA-F]{3,8}\b/);
});

test("UX-RESP-01: every selector carries the V12 prefix", () => {
  for (const key of Object.keys(MQ)) {
    for (const rule of rulesOf(key)) {
      for (const selector of rule.selectors) {
        assert.ok(selector === PFX || selector.startsWith(`${PFX} `), `${key}: ${selector}`);
      }
    }
  }
});

test("UX-RESP-01: media queries never match portrait phones and split the other viewports", () => {
  const viewports = [
    { name: "iPhone portrait 390x844", w: 390, h: 844, pointer: "coarse", hover: "none", expect: [] },
    { name: "small phone portrait 360x640", w: 360, h: 640, pointer: "coarse", hover: "none", expect: [] },
    { name: "large phone portrait 430x932", w: 430, h: 932, pointer: "coarse", hover: "none", expect: [] },
    { name: "phone portrait edge 699x900", w: 699, h: 900, pointer: "coarse", hover: "none", expect: [] },
    { name: "iPhone landscape 844x390", w: 844, h: 390, pointer: "coarse", hover: "none", expect: ["land", "land2"] },
    { name: "iPhone SE landscape 667x375", w: 667, h: 375, pointer: "coarse", hover: "none", expect: ["land"] },
    { name: "tablet portrait 768x1024", w: 768, h: 1024, pointer: "coarse", hover: "none", expect: ["wide", "tablet"] },
    { name: "tablet landscape 1024x768", w: 1024, h: 768, pointer: "coarse", hover: "none", expect: ["wide", "tablet"] },
    { name: "laptop 1366x768", w: 1366, h: 768, pointer: "fine", hover: "hover", expect: ["wide", "desktop", "fine"] },
    { name: "desktop 1920x1080", w: 1920, h: 1080, pointer: "fine", hover: "hover", expect: ["wide", "desktop", "fine"] },
    { name: "desktop 1280x720", w: 1280, h: 720, pointer: "fine", hover: "hover", expect: ["wide", "desktop", "fine"] },
  ];
  for (const viewport of viewports) {
    const actual = Object.keys(MQ).filter((key) => matches(MQ[key], viewport)).sort();
    assert.deepEqual(actual, [...viewport.expect].sort(), viewport.name);
  }
});

test("UX-RESP-01: tablet and desktop unlock the 430 px caps", () => {
  const page = ruleFor("wide", ".page");
  assert.equal(page.get("max-width"), "none");
  assert.match(page.get("min-height"), /100dvh/);
  for (const selector of [".page > .topbar", ".app-layout > .content"]) {
    const inset = ruleFor("wide", selector);
    assert.equal(inset.get("padding-left"), "var(--sx-resp-pad-left)", selector);
    assert.equal(inset.get("padding-right"), "var(--sx-resp-pad-right)", selector);
  }
  assert.equal(ruleFor("wide", ".page > .topbar").get("max-width"), "none");
  const wideVars = ruleFor("wide", "");
  assert.match(wideVars.get("--sx-resp-pad-left"), /env\(safe-area-inset-left\).*calc\(\(100% - var\(--sx-resp-page-max\)\) \/ 2\)/);
  assert.match(wideVars.get("--sx-resp-pad-right"), /env\(safe-area-inset-right\).*calc\(\(100% - var\(--sx-resp-page-max\)\) \/ 2\)/);
  const tabs = ruleFor("wide", ".content > nav.tabs");
  assert.equal(tabs.get("position"), "static");
  assert.equal(tabs.get("max-width"), "none");
  assert.equal(tabs.get("transform"), "none");
  assert.equal(tabs.get("flex-direction"), "row");
  assert.equal(tabs.get("max-height"), "none");
  assert.equal(ruleFor("wide", "").get("--sx-resp-page-max"), "900px");
  assert.equal(ruleFor("desktop", "").get("--sx-resp-page-max"), "1520px");
  const footer = ruleFor("wide", ".combat-primary-footer");
  assert.match(footer.get("bottom"), /env\(safe-area-inset-bottom\)/);
  const dialog = ruleFor("wide", "dialog#actionWorkspaceRoot");
  assert.equal(dialog.get("inset"), "0");
  assert.equal(dialog.get("margin"), "auto");
  assert.match(dialog.get("width"), /720px/);
  assert.equal(dialog.get("border-radius"), "20px");
  assert.equal(ruleFor("wide", ".confirm-sheet").get("align-items"), "center");
  assert.equal(ruleFor("wide", ".confirm-sheet__panel").get("max-width"), "520px");
  assert.equal(ruleFor("wide", ".portrait-editor").get("align-items"), "center");
  assert.equal(ruleFor("wide", ".portrait-editor__panel").get("max-width"), "520px");
  assert.equal(ruleFor("wide", ".sara-task-dock").get("max-width"), "960px");
});

test("UX-RESP-01: combat shell has explicit columns for tablet, wide landscape phone and desktop", () => {
  const tablet = ruleFor("tablet", ".sara-combat-shell");
  assert.match(tablet.get("grid-template-columns"), /minmax\(185px, \.34fr\) minmax\(0, 1fr\)/);
  assert.match(tablet.get("grid-template-areas"), /"budget phase"/);
  const land2 = ruleFor("land2", ".sara-combat-shell");
  assert.equal(land2.get("grid-template-columns"), tablet.get("grid-template-columns"));
  const desktop = ruleFor("desktop", ".sara-combat-shell");
  assert.equal(desktop.get("grid-template-columns"), "minmax(340px, 420px) minmax(0, 1fr)");
  assert.deepEqual(desktop.get("grid-template-areas").match(/"[^"]+"/g), [
    '"heading heading"', '"resources phase"', '"status phase"',
    '"budget phase"', '"navigation phase"', '"turn phase"', '"pending pending"',
  ]);
  assert.equal(desktop.get("grid-template-rows"), "auto max-content max-content max-content max-content 1fr auto");
  assert.equal(desktop.get("align-items"), "start");
  assert.equal(ruleFor("desktop", ".sara-combat-shell [data-sara-task-region]").get("align-self"), "stretch");
});

test("UX-RESP-01: desktop profile uses two columns and card lists use two columns", () => {
  const main = ruleFor("desktop", "#profilePanel .main");
  assert.equal(main.get("display"), "grid");
  assert.match(main.get("grid-template-columns"), /minmax\(360px, 440px\) minmax\(0, 1fr\)/);
  assert.match(main.get("grid-template-rows"), /repeat\(5, max-content\) minmax\(0, 1fr\)/);
  assert.equal(ruleFor("desktop", "#profilePanel .main > *").get("grid-column"), "2");
  const skills = ruleFor("desktop", '#profilePanel .main > [data-sara-key="profile-skills"]');
  assert.equal(skills.get("grid-column"), "2");
  assert.equal(skills.get("grid-row"), "1 / span 6");
  const abilities = ruleFor("desktop", '#profilePanel .main > [data-sara-key="profile-abilities"]');
  assert.equal(abilities.get("position"), "sticky");
  assert.match(abilities.get("top"), /--sx-head-h/);
  for (const selector of ["#inventoryPanel .inventory-list", "#spellsPanel .spell-grid", "#lorePanel .lore-note-cards"]) {
    assert.match(ruleFor("desktop", selector).get("grid-template-columns"), /^repeat\(2, minmax\(0, 1fr\)\)$/, selector);
  }
  const tabButtons = ruleFor("desktop", ".content > nav.tabs .tab-btn");
  assert.equal(tabButtons.get("flex"), "1 1 0");
  assert.equal(tabButtons.get("max-width"), "190px");
  assert.equal(ruleFor("desktop", ".content > nav.tabs").get("flex-wrap"), "nowrap");
});

test("UX-RESP-01: landscape phone gets a left rail, compact header and shifted footer", () => {
  const rail = ruleFor("land", ".content > nav.tabs");
  assert.equal(rail.get("position"), "fixed");
  assert.equal(rail.get("left"), "0");
  assert.equal(rail.get("flex-direction"), "column");
  assert.match(rail.get("width"), /var\(--sx-resp-rail\).*env\(safe-area-inset-left\)/);
  assert.equal(ruleFor("land", "").get("--sx-resp-rail"), "72px");
  assert.equal(ruleFor("land", "").get("--sx-v12-head"), "44px");
  const page = ruleFor("land", ".page");
  assert.equal(page.get("max-width"), "none");
  assert.match(page.get("padding"), /var\(--sx-resp-rail\)/);
  const footer = ruleFor("land", ".combat-primary-footer");
  assert.match(footer.get("left"), /var\(--sx-resp-rail\)/);
  assert.equal(footer.get("transform"), "none");
  assert.equal(ruleFor("land", ".topbar .sara-head__tags").get("display"), "none");
  assert.match(ruleFor("land", "dialog#actionWorkspaceRoot").get("max-height"), /100dvh/);
});

test("UX-RESP-01: compact mouse sizing is limited to fine pointers", () => {
  const tokens = ruleFor("fine", "");
  assert.equal(tokens.get("--sx-v12-touch"), "36px");
  assert.equal(tokens.get("--sx-v12-compact"), "32px");
  assert.ok(ruleFor("fine", ".content > nav.tabs .tab-btn:hover:not(.is-active)").has("background"));
  assert.doesNotMatch(source.replace(/@media \(min-width: 700px\) and \(pointer: fine\)[\s\S]*$/, ""), /--sx-v12-touch\s*:/);
});

test("UX-RESP-01: original portrait caps stay untouched in the source files", () => {
  const expectations = [
    ["styles/sara-ux-bridge.css", /\.page\{max-width:430px;/],
    ["styles/sara-ux-bridge.css", /nav\.tabs\{position:fixed;[^}]*max-width:430px/],
    ["styles/sara-ux-bridge.css", /\.portrait-editor__panel \{[^}]*max-width: 430px/],
    ["styles/sara-ux-combat.css", /\.combat-primary-footer\{[^}]*max-width:430px/],
    ["styles/sara-ux-workspace.css", /\.confirm-sheet__panel\{[^}]*max-width:430px/],
    ["styles/sara-ux-workspace.css", /dialog#actionWorkspaceRoot\{[^}]*width:min\(430px,100%\)/],
  ];
  for (const [file, pattern] of expectations) {
    assert.match(fs.readFileSync(file, "utf8"), pattern, `${file} lost its portrait cap`);
  }
});

test("UX-RESP-01: sticky profile column has no clipping ancestors", () => {
  if (!/position:\s*sticky/.test(source)) return;
  const ancestors = new Set([".page", ".app-layout", ".content", ".tab-panels", ".tab-panel", "#profilePanel", ".main"]);
  const offenders = [];
  const walk = (css, file, context) => {
    for (const { prelude, body } of parseRuleBlocks(css)) {
      if (prelude.startsWith("@")) {
        if (/max-width|max-height/.test(prelude) && !/min-width:\s*1100px/.test(prelude)) continue;
        walk(body, file, prelude);
        continue;
      }
      for (const selector of prelude.split(",")) {
        const last = selector.trim().split(/[\s>+~]+/).pop()
          .replace(/\[[^\]]*\]/g, "").replace(/::?[\w-]+(\([^)]*\))?/g, "");
        if (!ancestors.has(last)) continue;
        if (/(^|;)\s*overflow(-x|-y)?\s*:\s*(hidden|auto|scroll)\b/.test(body)) {
          offenders.push(`${file}: ${context ?? ""} ${selector.trim()}`);
        }
      }
    }
  };
  for (const name of fs.readdirSync("styles").filter((entry) => entry.endsWith(".css"))) {
    walk(stripComments(fs.readFileSync(`styles/${name}`, "utf8")), name, null);
  }
  assert.deepEqual(offenders, []);
});
