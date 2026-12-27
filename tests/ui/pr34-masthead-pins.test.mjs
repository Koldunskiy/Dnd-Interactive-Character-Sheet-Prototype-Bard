import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseRuleBlocks } from "../helpers/css-blocks.mjs";
import { MAST_WIDE_QUERY } from "../../scripts/ui/masthead.js";

const PFX = "body.sara-ux.sara-ux.sara-ux.sx-v11.sx-v12";
const PFX6 = "body.sara-ux.sara-ux.sara-ux.sara-ux.sara-ux.sara-ux.sx-v11.sx-v12";
const read = (path) => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

test("PR34-MAST: the wide query of the script equals the wide block of the responsive sheet", () => {
  const blocks = parseRuleBlocks(strip(read("styles/sara-ux-responsive.css")));
  assert.ok(blocks.some(({ prelude }) => prelude === `@media ${MAST_WIDE_QUERY}`));
});

test("PR34-MAST: the codex sheet makes the header sticky and generic cards no longer wipe its art", () => {
  const codex = read("styles/sara-ux-codex.css");
  assert.ok(codex.includes(`${PFX6} .card:not(.topbar),`));
  const rule = parseRuleBlocks(strip(codex)).find(({ prelude }) => prelude === `${PFX6} .topbar.card`);
  assert.ok(rule, "codex header rule is missing");
  assert.match(rule.body, /position:\s*sticky;/);
  assert.match(rule.body, /top:\s*0;/);
  assert.match(rule.body, /z-index:\s*60;/);
  assert.doesNotMatch(rule.body, /background-image/);
});

test("PR34-MAST: masthead block in the V12 sheet", () => {
  const css = read("styles/sara-ux-v12.css");
  const start = css.indexOf("/* PR34-MAST:");
  assert.ok(start >= 0, "masthead block is missing");
  const block = css.slice(start);
  assert.ok(block.includes(`${PFX} .topbar.card {`));
  assert.match(block, /var\(--mast-art, radial-gradient/);
  for (const [panel, file] of [
    ["sheet", "sheet"], ["melee", "melee"], ["techniques", "techniques"], ["spells", "spells"],
    ["inventory", "inventory"], ["lore", "lore"], ["spell-library", "library"], ["technique-book", "technique-book"], ["infusions", "infusions"],
  ]) {
    assert.ok(block.includes(`${PFX} .topbar[data-chapter="${panel}"] { --mast-art: url("../assets/chapters/${file}.webp"); }`), panel);
  }
  assert.match(block, /\.tab-panel > \.chapter \{\s*display: none;\s*\}/);
  assert.match(block, /\.tab-panel\.tab-panel:not\(\[data-panel="profile"\]\) \{\s*--sx-head-h: inherit;\s*\}/);
  assert.doesNotMatch(block, /realm\.webp/);
});

test("PR34-MAST: tabs in the header are styled only on wide screens and the title hides on landscape phones", () => {
  const css = strip(read("styles/sara-ux-responsive.css"));
  const media = (prelude) => parseRuleBlocks(css).find((block) => block.prelude === prelude);
  const wide = parseRuleBlocks(media("@media (min-width: 700px) and (min-height: 501px)").body);
  const nav = wide.find(({ prelude }) => prelude === `${PFX} .topbar > nav.tabs`);
  assert.ok(nav, "header nav rule is missing");
  assert.match(nav.body, /grid-row:\s*3;/);
  assert.match(nav.body, /position:\s*static;/);
  assert.match(nav.body, /flex-direction:\s*row;/);
  assert.ok(wide.some(({ prelude }) => prelude === `${PFX} .topbar > nav.tabs .tab-btn.is-active`));
  const tablet = parseRuleBlocks(media("@media (min-width: 700px) and (max-width: 1099px) and (min-height: 501px)").body);
  assert.ok(tablet.some(({ prelude, body }) => prelude.includes(`${PFX} .topbar > nav.tabs .tab-btn__icon`) && /display:\s*none;/.test(body)));
  const land = parseRuleBlocks(media("@media (orientation: landscape) and (max-height: 500px)").body);
  assert.ok(land.some(({ prelude, body }) => prelude === `${PFX} .topbar .mast-title` && /display:\s*none;/.test(body)));
});

test("PR34-MAST: sara-head binds the masthead next to the compact header", () => {
  const head = read("scripts/render/sara-head.js");
  assert.match(head, /import \{ bindMasthead \} from "\.\.\/ui\/masthead\.js";/);
  assert.match(head, /bindCompactHeader\(\);\s*bindMasthead\(topbar\);\s*syncHeadHeight\(topbar\);/);
});

test("PR34-MAST-2: the title joins the tag row on wide screens and the compact header becomes one row from 1100 px", () => {
  const css = strip(read("styles/sara-ux-responsive.css"));
  const media = (prelude) => parseRuleBlocks(css).find((block) => block.prelude === prelude);
  const wide = parseRuleBlocks(media("@media (min-width: 700px) and (min-height: 501px)").body);
  const tags = wide.find(({ prelude }) => prelude === `${PFX} .topbar .sara-head__tags`);
  assert.ok(tags, "tags rule is missing");
  assert.match(tags.body, /grid-column:\s*1 \/ 3;/);
  const title = wide.find(({ prelude }) => prelude === `${PFX} .topbar .mast-title`);
  assert.ok(title, "title rule is missing");
  for (const pattern of [/grid-column:\s*3 \/ -1;/, /grid-row:\s*2;/, /width:\s*0;/, /min-width:\s*100%;/, /text-overflow:\s*ellipsis;/]) assert.match(title.body, pattern);
  const desktop = parseRuleBlocks(media("@media (min-width: 1100px) and (min-height: 501px)").body);
  const columns = desktop.find(({ prelude }) => prelude === `${PFX} .topbar[data-compact]`);
  assert.ok(columns, "compact grid rule is missing");
  assert.match(columns.body, /grid-template-columns:\s*auto auto minmax\(0, 1fr\) auto auto;/);
  const compactNav = desktop.find(({ prelude }) => prelude === `${PFX} .topbar[data-compact] > nav.tabs`);
  assert.ok(compactNav, "compact nav rule is missing");
  assert.match(compactNav.body, /grid-column:\s*3;/);
  assert.match(compactNav.body, /grid-row:\s*1;/);
});

test("PR34-MAST-2: on phones the title strip is 28px", () => {
  const css = read("styles/sara-ux-v12.css");
  const block = strip(css.slice(css.indexOf("/* PR34-MAST:")));
  const rule = parseRuleBlocks(block).find(({ prelude }) => prelude === `${PFX} .topbar .mast-title`);
  assert.ok(rule, "title rule is missing");
  assert.match(rule.body, /min-height:\s*28px;/);
  assert.match(rule.body, /padding-top:\s*4px;/);
});

test("PR34-MAST-2: the title row has no fixed height and the compact one-row header sizes its tabs and name", () => {
  const css = strip(read("styles/sara-ux-responsive.css"));
  const media = (prelude) => parseRuleBlocks(css).find((block) => block.prelude === prelude);
  const wide = parseRuleBlocks(media("@media (min-width: 700px) and (min-height: 501px)").body);
  const title = wide.find(({ prelude }) => prelude === `${PFX} .topbar .mast-title`);
  assert.ok(title, "title rule is missing");
  assert.doesNotMatch(title.body, /min-height:\s*78px/);
  assert.match(title.body, /display:\s*block;/);
  assert.match(title.body, /text-align:\s*right;/);
  const desktop = parseRuleBlocks(media("@media (min-width: 1100px) and (min-height: 501px)").body);
  const name = desktop.find(({ prelude }) => prelude === `${PFX} .topbar.topbar.topbar[data-compact] #heroName`);
  assert.ok(name, "compact name rule is missing");
  assert.match(name.body, /display:\s*block;/);
  assert.match(name.body, /max-width:\s*320px;/);
  const tab = desktop.find(({ prelude }) => prelude === `${PFX} .topbar[data-compact] > nav.tabs .tab-btn`);
  assert.ok(tab, "compact tab rule is missing");
  assert.match(tab.body, /height:\s*44px;/);
  const nav = desktop.find(({ prelude }) => prelude === `${PFX} .topbar[data-compact] > nav.tabs`);
  assert.match(nav.body, /margin:\s*0;/);
});
