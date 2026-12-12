import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as inv from "../../scripts/render/render-inventory.js";

test("F.1/F.5 inventory filter click narrows the list", () => {
  const cards = [
    { textContent: "Дубинка", hidden: false, dataset: { inventoryCategory: "weapon", inventoryEquipped: "true" } },
    { textContent: "Факелы", hidden: false, dataset: { inventoryCategory: "consumable", inventoryEquipped: "false" } },
  ];
  const groups = [
    { hidden: false, querySelectorAll: () => [cards[0]] },
    { hidden: false, querySelectorAll: () => [cards[1]] },
  ];
  const chip = {
    dataset: { inventoryFilter: "weapon" },
    getAttribute: (name) => name === "data-inventory-filter" ? "weapon" : null,
    setAttribute() {},
  };
  const panel = {
    contains: (node) => node === chip,
    querySelector: (selector) => selector === "[data-sara-inventory-search]" ? { value: "" } : null,
    querySelectorAll: (selector) => selector === ".inventory-item-card" ? cards
      : selector === ".inventory-item-group" ? groups
      : selector === "[data-inventory-filter]" ? [chip] : [],
  };
  try {
    assert.equal(inv.handleInventoryFilterClick({ target: { closest: () => chip } }, panel), true);
    assert.deepEqual(cards.map((card) => card.hidden), [false, true]);
    assert.deepEqual(groups.map((group) => group.hidden), [false, true]);
  } finally {
    inv.setInventoryFilter("all");
  }
});

test("F.5 no native confirm calls outside the confirmation module", () => {
  for (const file of ["scripts/app.js", "scripts/action-handlers.js", "scripts/workspace/controller.js"]) {
    const source = readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /window\??\.confirm|globalThis\.window\?\.confirm/, file);
  }
});

test("F.2 UX-SARA CSS blocks are paired and cover all areas", () => {
  const css = readFileSync(new URL("../../styles/sara-ui.css", import.meta.url), "utf8");
  const begins = [...css.matchAll(/\/\* UX-SARA ([\w-]+) begin \*\//g)].map((match) => match[1]);
  const ends = [...css.matchAll(/\/\* UX-SARA ([\w-]+) end \*\//g)].map((match) => match[1]);
  assert.deepEqual(begins, ends);
  assert.ok(begins.length >= 5, `expected at least 5 UX-SARA blocks, got ${begins.length}`);
});

test("F.8 confirm sheet CSS does not shrink the overlay on mobile", () => {
  const css = readFileSync(new URL("../../styles/sara-ux-workspace.css", import.meta.url), "utf8");
  const mobileBlocks = [...css.matchAll(/@media \(max-width: 699px\) \{([\s\S]*?)\n\}/g)]
    .map((match) => match[1]);
  for (const block of mobileBlocks) {
    assert.doesNotMatch(block, /\.confirm-sheet\s*\{[^}]*width:\s*calc\(100vw - 24px\)/);
  }
  const dangerConfirm = css.match(/\.confirm-sheet\[data-confirm-tone="?danger"?\][^{}]*\[data-confirm-sheet-confirm\][^{}]*\{([\s\S]*?)\}/)?.[1] ?? "";
  const dangerPanel = css.match(/\.confirm-sheet__panel\[data-confirm-tone="?danger"?\][^{}]*\{([\s\S]*?)\}/)?.[1] ?? "";
  const danger = dangerConfirm || dangerPanel;
  assert.ok(danger, "danger confirm-sheet tone should style its confirm button or panel");
  assert.match(danger, /(?:background|background-color):/);
  assert.match(danger, /border(?:-color)?:/);
  assert.match(danger, /color:/);
});

test("F.8 confirm sheet is labelled by its title", () => {
  const source = readFileSync(new URL("../../scripts/ui/confirm-sheet.js", import.meta.url), "utf8");
  assert.match(source, /id="confirm-sheet-title"/);
  assert.match(source, /aria-labelledby/);
});

test("F.12 mobile ability rows have two columns and a full-width name cell", () => {
  const css = readFileSync(new URL("../../styles/profile.css", import.meta.url), "utf8");
  const block = css.match(/@media \(max-width: 699px\) \{([\s\S]*)\}\s*$/)?.[1] ?? "";
  assert.match(block, /profile-ability-row\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(block, /profile-ability-row th\s*\{[^}]*grid-column:\s*1\s*\/\s*-1/);
});

test("F.11 dirty workspace transition is guarded and confirmed transitions skip native confirm", async () => {
  const appSource = readFileSync(new URL("../../scripts/app.js", import.meta.url), "utf8");
  assert.match(appSource, /title: "Закрыть незавершённый ввод\?"/);
  assert.match(appSource, /message: "Незавершённый ввод в рабочей панели будет закрыт без применения\."/);
  assert.match(appSource, /confirmLabel: "Закрыть без применения"/);
  assert.match(appSource, /cancelLabel: "Остаться"/);
  assert.match(appSource, /tone: "danger"/);
  const controllerSource = readFileSync(new URL("../../scripts/workspace/controller.js", import.meta.url), "utf8");
  assert.match(controllerSource, /export function hasDirtyWorkspaceInput/);
  assert.match(controllerSource, /prepareWorkspaceCharacterTransition\(target, continuation = null, \{ confirmed = false \} = \{\}\)/);
  const controller = await import("../../scripts/workspace/controller.js");
  assert.equal(controller.hasDirtyWorkspaceInput(), false);
  globalThis.window = {
    confirm: () => { throw new Error("native confirm must not be called"); },
  };
  assert.equal(controller.prepareWorkspaceCharacterTransition("aurelia", null, { confirmed: true }).ok, true);
  delete globalThis.window;
});

test("H6 dirty workspace checks use all sessions and exact Russian copy", () => {
  const source = readFileSync(new URL("../../scripts/app.js", import.meta.url), "utf8");
  assert.doesNotMatch(source, /Есть незавершённый ввод\?/);
  assert.match(source, /title: "Закрыть незавершённый ввод\?"/);
  assert.doesNotMatch(source, /hasDirtyWorkspaceInput\(activeContext\)|hasDirtyWorkspaceInput\(context\)/);
  assert.equal((source.match(/hasDirtyWorkspaceInput\(\)/g) ?? []).length, 2);
});

test("H7 Sara ability grid CSS is not used for a nonexistent profile grid", () => {
  const css = readFileSync(new URL("../../styles/profile.css", import.meta.url), "utf8");
  const profileSource = readFileSync(new URL("../../scripts/render/render-profile.js", import.meta.url), "utf8");
  assert.match(profileSource, /profile-ability-grid/);
  assert.match(css, /\.page\[data-character-id="sara-velaris"\] \.profile-ability-row\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
});

test("H5 end-battle handler reports settlement only through onSettled", () => {
  const source = readFileSync(new URL("../../scripts/workspace/controller.js", import.meta.url), "utf8");
  const block = source.match(/if \(action === "end-battle"\) \{([\s\S]*?)\n  \}/)?.[1] ?? "";
  assert.doesNotMatch(block, /if \(result\.status === "rejected"/);
  assert.match(block, /onSettled:\s*reportSettled/);
});

test("H3 concentration handlers are guarded after submission verification", () => {
  const source = readFileSync(new URL("../../scripts/workspace/controller.js", import.meta.url), "utf8");
  const guard = 'if (active.submitting || draft.stage === "verification"';
  const held = 'if (action === "incoming-concentration-held")';
  assert.ok(source.indexOf(guard) < source.indexOf(held));
  assert.match(source, /CONCENTRATION_CLEAR_ERRORS/);
  assert.match(source, /"stale-session": "Сеанс персонажа изменился\. Концентрация не снята\."/);
  assert.match(source, /\["applied", "unchanged"\]\.includes\(cleared\.status\)/);
});
