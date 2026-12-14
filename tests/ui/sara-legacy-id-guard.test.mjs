import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const GUARD = ':where(.page:not([data-character-id="sara-velaris"])) ';
const GUARDED = [
  "#profilePanel .ability-adjust-btn",
  "#profilePanel .ability-card-score",
  "#profilePanel .ability-card-stat-inline .ability-card-stat-badge",
  "#profilePanel .hero-stat-card",
  "#profilePanel .level-inline-btn",
  "#profilePanel .level-stat-row__controls",
  "#profilePanel .profile-skill-card",
  "#profilePanel .profile-skill-controls",
  "#profilePanel .profile-skill-controls .skill-toggle-btn",
  "#profilePanel .profile-skill-grid",
  "#profilePanel .profile-skill-groups",
  "#profilePanel .profile-skill-status",
  "#profilePanel .profile-skill-value",
  "#profilePanel .save-toggle-btn",
  "#inventoryPanel .inventory-equip-toggle",
  "#inventoryPanel .inventory-item-card",
  "#inventoryPanel .inventory-item-expandable",
  "#inventoryPanel .inventory-item-main",
  "#inventoryPanel .inventory-item-summary",
  "#inventoryPanel .inventory-item-title",
];

test("legacy id rules that beat the Sara skin are guarded for Sara", () => {
  const css = ["styles/profile.css", "styles/inventory.css"]
    .map((file) => readFileSync(file, "utf8")).join("\n");
  for (const selector of GUARDED) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const all = [...css.matchAll(new RegExp(`${escaped}(?=[\\s,{])`, "g"))];
    assert.ok(all.length > 0, `missing selector ${selector}`);
    for (const match of all) {
      assert.equal(css.slice(match.index - GUARD.length, match.index), GUARD,
        `unguarded legacy selector ${selector}`);
    }
  }
});
