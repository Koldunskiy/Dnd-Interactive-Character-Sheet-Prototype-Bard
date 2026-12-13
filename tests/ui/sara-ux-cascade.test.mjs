import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const cssFiles = [
  "sara-ux-v10.css",
  "sara-ux-bridge.css",
  "sara-ux-combat.css",
  "sara-ux-inventory.css",
  "sara-ux-lore.css",
  "sara-ux-profile.css",
  "sara-ux-techniques.css",
  "sara-ux-workspace.css",
  "sara-ux-icons.css",
  "sara-ux-motion.css",
  "sara-ux-v11-combat.css",
  "sara-ux-v11-profile.css",
  "sara-ux-v11-attack.css",
  "sara-ux-v11-commands.css",
  "sara-ux-v11-tabs.css",
];

async function readCss(name) {
  return readFile(resolve(root, name.startsWith("sara-ux") ? `styles/${name}` : `styles/${name}`), "utf8");
}

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function topLevelSelectors(css) {
  const clean = stripComments(css);
  const selectors = [];
  function walk(source) {
    let cursor = 0;
    while (cursor < source.length) {
      const opening = source.indexOf("{", cursor);
      if (opening < 0) break;
      const prelude = source.slice(cursor, opening).trim();
      let depth = 1;
      let closing = opening + 1;
      while (closing < source.length && depth > 0) {
        if (source[closing] === "{") depth += 1;
        if (source[closing] === "}") depth -= 1;
        closing += 1;
      }
      const body = source.slice(opening + 1, closing - 1);
      if (/^@(?:media|supports|layer|container)\b/i.test(prelude)) {
        walk(body);
      } else if (prelude && !/^@(?:keyframes|font-face|charset|import)\b/i.test(prelude)) {
        for (const selector of prelude.split(",")) {
          const value = selector.trim();
          if (value) selectors.push(value);
        }
      }
      cursor = closing;
    }
  }
  walk(clean);
  return selectors;
}

function specificity(selector) {
  let total = [0, 0, 0];
  const functionalArgs = [...selector.matchAll(/:(?:not|is|has)\(([^()]*)\)/g)];
  let functionalSpecificity = [0, 0, 0];
  for (const match of functionalArgs) {
    const candidates = match[1].split(",").map((value) => specificity(value.trim()));
    const max = candidates.reduce((best, value) => {
      return compareSpecificity(value, best) > 0 ? value : best;
    }, [0, 0, 0]);
    if (compareSpecificity(max, functionalSpecificity) > 0) functionalSpecificity = max;
  }
  let clean = selector
    .replace(/:where\([^)]*\)/g, "")
    .replace(/:(?:not|is|has)\(([^()]*)\)/g, "");
  clean = clean.replace(/\*[^*]*\*/g, "");
  const ids = clean.match(/#[A-Za-z_-][\w-]*/g) ?? [];
  const classesAndAttrs = clean.match(/(?:\.[A-Za-z_-][\w-]*|\[[^\]]+\]|:[A-Za-z_-][\w-]*(?:\([^)]*\))?)/g) ?? [];
  const pseudoElements = clean.match(/::[A-Za-z_-][\w-]*(?:\([^)]*\))?/g) ?? [];
  const elements = clean
    .replace(/#[A-Za-z_-][\w-]*/g, "")
    .replace(/\.[A-Za-z_-][\w-]*|\[[^\]]+\]|::?[A-Za-z_-][\w-]*(?:\([^)]*\))?/g, " ")
    .match(/[A-Za-z][A-Za-z0-9_-]*/g) ?? [];
  total[0] += ids.length;
  total[1] += classesAndAttrs.length;
  total[2] += pseudoElements.length + elements.length;
  total[0] += functionalSpecificity[0];
  total[1] += functionalSpecificity[1];
  total[2] += functionalSpecificity[2];
  return total;
}

function compareSpecificity(left, right) {
  for (let i = 0; i < 3; i += 1) {
    if (left[i] !== right[i]) return left[i] - right[i];
  }
  return 0;
}

test("Sara UX cascade uses safe variables and PFX specificity", async () => {
  const css = {};
  for (const name of cssFiles) css[name] = await readCss(name);

  const bannedVars = /var\(--(?:bg|card|card2|line|text|muted|gold|gold2|wine|wine2|ok|bad)\)/g;
  const bannedHex = /#(?:000|3a1c22|12090b|33181d|120b0d|2b1a1e|2a1a0e|ffb3bd|ffd2d8|d6ae60|f0c97b|090607|1a0b0e|241015|8a2436|b53a4f|b6f0cb|a9e6c3|4ea978|e6d8cf)\b/gi;

  for (const name of cssFiles) {
    const source = stripComments(css[name]);
    if (name !== "sara-ux-bridge.css") {
      assert.doesNotMatch(source, bannedVars, `${name} retains old variable names`);
      assert.doesNotMatch(source, bannedHex, `${name} retains forbidden hex`);
    } else {
      let outsideTokens = source;
      outsideTokens = outsideTokens.replace(
        /body\.sara-ux\.sara-ux\.sara-ux\{[^}]*--sx-bg:var\(--bg\)[^}]*\}/g,
        "",
      );
      outsideTokens = outsideTokens.replace(
        /:root\[data-theme="teal-slate"\] body\.sara-ux\.sara-ux\.sara-ux\{[^}]*--sx-on-accent:[^}]*\}/g,
        "",
      );
      assert.doesNotMatch(outsideTokens, bannedVars, "bridge outside tokens retains old variable names");
      assert.doesNotMatch(source, bannedHex, "bridge retains forbidden hex");
    }

    for (const selector of topLevelSelectors(source)) {
      assert.match(selector, /^body\.sara-ux\.sara-ux\.sara-ux|^:root\[data-theme="teal-slate"\] body\.sara-ux\.sara-ux\.sara-ux/, `${name}: selector lacks PFX: ${selector}`);
    }
  }

  const pfx = "body.sara-ux.sara-ux.sara-ux";
  const pairs = [
    [pfx + " button", '.page[data-character-id="sara-velaris"] button'],
    [pfx + " button.primary", '.page[data-character-id="sara-velaris"] button.primary'],
    [pfx + " h2", '.page[data-character-id="sara-velaris"] h2'],
    [pfx + " .profile-skill-grid", '.page[data-character-id="sara-velaris"] .profile-skill-grid'],
    [pfx + " .sara-hud__track", '.page[data-character-id="sara-velaris"] .sara-hud__track'],
    [pfx + " .sara-hud__fill", '.page[data-character-id="sara-velaris"] .sara-hud__fill'],
    [pfx + " .sara-hud__primary", '.page[data-character-id="sara-velaris"] .sara-hud__primary'],
    [pfx + " input[type=text]", '.page[data-character-id="sara-velaris"] input:not([type="radio"]):not([type="file"])'],
    [pfx + " .sara-details", '.page[data-character-id="sara-velaris"] .sara-details'],
    [pfx + " .hero-stat-card.stat", '.page[data-character-id="sara-velaris"] .hero-stat-card'],
    [pfx + " .sara-biography details", '.page[data-character-id="sara-velaris"] .sara-biography details'],
    [pfx + " .sara-combat-shell .combat-workspace-host:not([hidden])", ".sara-combat-shell .combat-workspace-host:not([hidden])"],
    [pfx + " .battle-console-init-form[data-initiative-presentation=\"true\"]", '.battle-console-init-form[data-initiative-presentation="true"]'],
    [pfx + " .profile-ability-row th", '.page[data-character-id="sara-velaris"] .profile-ability-row th'],
    [pfx + " .profile-ability-row td", '.page[data-character-id="sara-velaris"] .profile-ability-row td'],
    [pfx + " .profile-ability-row td:last-child", '.page[data-character-id="sara-velaris"] .profile-ability-row td:last-child'],
  ];
  for (const [newSelector, oldSelector] of pairs) {
    const newSpecificity = specificity(newSelector);
    const oldSpecificity = specificity(oldSelector);
    assert.ok(compareSpecificity(newSpecificity, oldSpecificity) > 0,
      `${newSelector} (${newSpecificity}) is not more specific than ${oldSelector} (${oldSpecificity})`);
  }

  assert.match(css["sara-ux-bridge.css"], /--sx-bg:var\(--bg\)/);
  assert.match(css["sara-ux-bridge.css"], /--sx-card:var\(--surface-2\)/);
  assert.doesNotMatch(css["sara-ux-profile.css"], /@media\s*\(max-width:\s*699px\)/);
  assert.match(css["sara-ux-profile.css"], /repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(css["sara-ux-profile.css"], /body\.sara-ux\.sara-ux\.sara-ux \.profile-ability-roll \.ability-card-stat-badge\{[^}]*text-transform:none/);
  assert.match(css["sara-ux-profile.css"], /body\.sara-ux\.sara-ux\.sara-ux \.profile-ability-name \.ability-card-score\{[^}]*overflow-wrap:anywhere/);
  assert.match(css["sara-ux-profile.css"], /body\.sara-ux\.sara-ux\.sara-ux \.profile-ability-row th,body\.sara-ux\.sara-ux\.sara-ux \.profile-ability-row td\{[^}]*width:auto[^}]*background:transparent[^}]*grid-column:auto/);
  assert.match(css["sara-ux-profile.css"], /body\.sara-ux\.sara-ux\.sara-ux \.profile-ability-row td:last-child\{border-radius:0\}/);
  assert.doesNotMatch(css["sara-ux-combat.css"], /\.battle-scene-menu\[open\]\{position:absolute/);
  assert.match(css["sara-ux-combat.css"], /\.battle-scene-menu > summary::after\{content:"⋯"/);
  assert.match(css["sara-ux-combat.css"], /body\.sara-ux\.sara-ux\.sara-ux \.battle-scene-menu\{position:relative[^}]*width:auto/);
  assert.match(css["sara-ux-combat.css"], /\.battle-scene-menu__panel\{position:absolute[^}]*top:calc\(100% \+ 6px\)/);
  assert.doesNotMatch(css["sara-ux-combat.css"], /\.sara-hud__resource--ki \.sara-hud__track\{display:none\}/);
  assert.match(css["sara-ux-combat.css"], /grid-template-columns:repeat\(auto-fit,minmax\(72px,1fr\)\)/);
});
