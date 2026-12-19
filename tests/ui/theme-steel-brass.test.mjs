import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import {
  THEME_IDS,
  applyResolvedTheme,
  getThemeDefault,
  isThemeId,
} from "../../scripts/themes.js";

const TEAL_SLATE_VARIABLES = (css) => {
  const block = css.match(/:root\[data-theme="teal-slate"\]\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
  return [...block.matchAll(/(--[\w-]+)\s*:/g)].map(([, name]) => name).sort();
};

function luminance(hex) {
  const channels = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255)
    .map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(first, second) {
  const [high, low] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (high + 0.05) / (low + 0.05);
}

test("steel-brass is a registered theme and Edvin uses it by default", () => {
  assert.equal(THEME_IDS.includes("steel-brass"), true);
  assert.equal(isThemeId("steel-brass"), true);
  assert.equal(getThemeDefault("edvin-kholt"), "steel-brass");
  const document = {
    documentElement: { dataset: {} },
    querySelector: () => ({ content: "" }),
  };
  assert.equal(applyResolvedTheme("steel-brass", document), true);
  assert.equal(document.documentElement.dataset.theme, "steel-brass");
  const meta = { content: "" };
  applyResolvedTheme("steel-brass", { documentElement: { dataset: {} }, querySelector: () => meta });
  assert.equal(meta.content, "#12151a");
});

test("steel-brass defines exactly the variables of teal-slate and keeps text contrast above 4.5", async () => {
  const css = await readFile(new URL("../../styles/tokens.css", import.meta.url), "utf8");
  const teal = TEAL_SLATE_VARIABLES(css);
  const steelBlock = css.match(/:root\[data-theme="steel-brass"\]\s*\{([\s\S]*?)\n\}/)?.[1] ?? "";
  const steel = [...steelBlock.matchAll(/(--[\w-]+)\s*:/g)].map(([, name]) => name).sort();
  assert.equal(teal.length, 40);
  assert.deepEqual(steel, teal);
  const value = (name) => steelBlock.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`))?.[1];
  for (const [foreground, background] of [
    ["--text", "--bg"], ["--text", "--surface"], ["--text", "--surface-3"],
    ["--muted", "--surface"], ["--muted-2", "--surface-3"], ["--accent", "--surface"],
    ["--accent-strong", "--surface"], ["--on-accent", "--accent"], ["--on-accent", "--accent-strong"],
    ["--accent-secondary", "--surface"], ["--accent-tertiary", "--surface"],
    ["--text", "--selected-surface"], ["--accent", "--selected-surface"],
    ["--success", "--success-surface"], ["--error", "--error-surface"], ["--warning", "--surface"],
  ]) {
    assert.ok(contrast(value(foreground), value(background)) >= 4.5, `${foreground} on ${background}`);
  }
});

test("every teal-slate rule outside tokens has a steel-brass twin", async () => {
  for (const file of ["theme-surfaces.css", "action-workspace.css"]) {
    const css = await readFile(new URL(`../../styles/${file}`, import.meta.url), "utf8");
    const teal = css.match(/:root\[data-theme="teal-slate"\]/g) ?? [];
    const steel = css.match(/:root\[data-theme="steel-brass"\]/g) ?? [];
    assert.equal(steel.length, teal.length, file);
  }
});
