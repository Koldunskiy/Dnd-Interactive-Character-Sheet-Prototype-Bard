import assert from "node:assert/strict";
import test from "node:test";
import { formatCurrencySummary, isEquippableItem } from "../../scripts/render/render-inventory.js";
import { getSaraHudModel, renderSaraHud } from "../../scripts/render/sara-hud.js";
import { deletePortrait, loadPortrait, savePortrait } from "../../scripts/portrait-store.js";

test("equip control stays available whether or not the item is equipped", () => {
  for (const id of ["amulet-of-health", "dragonhide-belt-plus-2", "insignia-of-claws"]) {
    assert.equal(isEquippableItem({ id, equipped: true }), true);
    assert.equal(isEquippableItem({ id, equipped: false }), true);
  }
  assert.equal(isEquippableItem({ id: "club", type: "weapon", weapon: {}, equipped: false }), true);
  assert.equal(isEquippableItem({ id: "rations", type: "gear" }), false);
});

test("wallet summary lists every non-zero coin", () => {
  assert.equal(formatCurrencySummary({ gp: 15, sp: 0 }), "15 зм · 0 см");
  assert.equal(formatCurrencySummary({ gp: 1, sp: 2, pp: 3, ep: 4, cp: 5 }),
    "1 зм · 2 см · 3 пм · 4 эм · 5 мм");
});

test("ki segments carry their own segment count", () => {
  const model = { profileId: "sara-velaris", hp: 10, maxHp: 20, tempHp: 0, armorClass: 18,
    ki: { current: 5, maximum: 17 }, practiced: { current: 1, maximum: 4 }, speed: 50,
    reactionAvailable: true, concentration: "", initiative: null, effects: [] };
  const markup = renderSaraHud(model);
  assert.match(markup, /sara-hud__segments"[^>]*--sara-segment-count:17/);
  assert.equal(typeof getSaraHudModel, "function");
});

test("portrait store keeps and removes a local portrait", async () => {
  const file = { size: 10, name: "p.png", type: "image/png" };
  assert.deepEqual(await savePortrait("test-character", file), { ok: true });
  assert.equal((await loadPortrait("test-character")).name, "p.png");
  assert.deepEqual(await savePortrait("test-character", { size: 99 * 1024 * 1024 }),
    { ok: false, reason: "too-large" });
  await deletePortrait("test-character");
  assert.equal(await loadPortrait("test-character"), null);
});
