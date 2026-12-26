import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  applySaraUxV12,
  isSaraSheet,
  isSaraUxV12,
  setSaraUxV12,
} from "../../scripts/render/shared/sara-ux-flag.js";
import { collectNestedRuleBlocks, parseRuleBlocks } from "../helpers/css-blocks.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const v12Path = path.join(root, "styles/sara-ux-v12.css");
const tokensPath = path.join(root, "styles/tokens.css");
const bridgePath = path.join(root, "styles/sara-ux-bridge.css");


test("V12 source guard: scope, fonts, radii, colors and variables", () => {
  const css = fs.readFileSync(v12Path, "utf8");
  const allowedPrefix = "body.sara-ux.sara-ux.sara-ux.sx-v11.sx-v12";

  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|rgba?\(/);
  assert.doesNotMatch(css, /(?:^|[;{])\s*font\s*:/m);
  for (const block of collectNestedRuleBlocks(css)) {
    for (const match of block.body.matchAll(/font-size:\s*([^;]+);/g)) {
      const value = match[1].trim();
      const px = value.match(/^(\d+(?:\.\d+)?)px$/);
      const rem = value.match(/^(\d+(?:\.\d+)?)rem$/);
      assert.ok(px || rem, `V12 font-size must be literal px or rem: ${value}`);
      const size = px ? Number(px[1]) : rem ? Number(rem[1]) * 16 : 0;
      const isFiveLabelBlock = block.prelude.split(",")
        .map((selector) => selector.trim())
        .every((selector) =>
          selector.endsWith(".stats.five .hero-stat-card.stat small"));
      if (isFiveLabelBlock) {
        assert.equal(value, "11px",
          "Only stats.five tile labels may use the 11px exception");
      } else {
        assert.ok(size >= 12, `V12 font-size must be at least 12px: ${value}`);
      }
    }
  }
  for (const match of css.matchAll(/([^{}]+)\{[^{}]*!important[^{}]*\}/g)) {
    const block = match[0];
    const normalized = block.replace(/\s+/g, " ").trim();
    const allowedHidden = /^body\.sara-ux\.sara-ux\.sara-ux\.sx-v11\.sx-v12 \[hidden\] \{\s*display: none !important;\s*\}$/;
    assert.ok(allowedHidden.test(normalized),
      `V12 !important is forbidden outside hidden: ${normalized}`);
  }
  for (const match of css.matchAll(/border-radius:\s*([^;]+);/g)) {
    const value = match[1].trim();
    assert.ok(value.startsWith("var(--") || value === "50%" || value === "0",
      `V12 border radius must use a token, 50%, or 0: ${value}`);
  }

  for (const line of css.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("@") || trimmed.startsWith("}") || trimmed.startsWith("/*")) continue;
    if (trimmed.includes("{") && !trimmed.startsWith(allowedPrefix)) {
      assert.fail(`V12 selector escaped the Sara UX scope: ${trimmed}`);
    }
  }

  const roots = [
    fs.readFileSync(tokensPath, "utf8"),
    fs.readFileSync(bridgePath, "utf8"),
    css,
  ].join("\n");
  const used = [...css.matchAll(/var\((--[^),\s]+)[^)]*\)/g)].map((match) => match[1]);
  const declared = new Set([...roots.matchAll(/(--[a-zA-Z0-9-]+)\s*:/g)].map((match) => match[1]));
  const runtime = new Set([
    "--sara-resource-fill",
    "--sara-segment-count",
    "--choice-columns",
    "--sx-head-h",
    "--sx-head-full",
    "--tab-count",
  ]);
  for (const variable of new Set(used)) {
    assert.ok(declared.has(variable) || runtime.has(variable), `Undefined CSS variable: ${variable}`);
  }
});

test("L-08 added V12 classes stay outside Sara markup except scoped passives", () => {
  const css = fs.readFileSync(v12Path, "utf8");
  const saraProfile = fs.readFileSync(
    path.join(root, "tests/snapshots/sara/profile.html"),
    "utf8",
  );
  const fixedAddedClasses = [
    "artificer-infusions",
    "artificer-infusions__summary",
    "artificer-infusions__tile",
    "artificer-infusions__list",
    "artificer-infusions__resources",
    "artificer-infusion",
    "artificer-resource",
    "artificer-resource__controls",
    "artificer-ac-breakdown",
    "artificer-prepared",
    "profile-summary-shell",
    "battle-hud--sheet",
  ];
  for (const className of fixedAddedClasses) {
    assert.doesNotMatch(saraProfile, new RegExp(className));
  }
  assert.match(
    css,
    /body\.sara-ux\.sara-ux\.sara-ux\.sx-v11\.sx-v12 \.aurelia-profile-shell \.profile-passives-heading/,
  );
});

test("V12 flag module defaults false and toggles explicitly", () => {
  setSaraUxV12(false);
  assert.equal(isSaraUxV12(), false);
  setSaraUxV12(true);
  assert.equal(isSaraUxV12(), true);
  setSaraUxV12(false);
});

test("D-06d flag helpers accept fixture objects without document", () => {
  const page = { dataset: { screen: "sheet", characterId: "sara-velaris" } };
  const body = { classList: { toggle() {} } };
  const root = { style: {} };
  const result = applySaraUxV12({ page, body, root });
  assert.equal(isSaraSheet(page), true);
  assert.equal(isSaraUxV12(), true);
  assert.equal(result, true);
  setSaraUxV12(false);
  assert.equal(isSaraSheet({ dataset: { screen: "characters", characterId: "sara-velaris" } }), false);
});
