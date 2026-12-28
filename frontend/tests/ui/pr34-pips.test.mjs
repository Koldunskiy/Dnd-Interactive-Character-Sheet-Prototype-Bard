import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { character as aurelia } from "../../data/character.js";
import { sara } from "../../data/sara.js";
import { getDerivedStats } from "../../scripts/derived-stats.js";
import { getSheetHudModel, renderSaraHud } from "../../scripts/render/sara-hud.js";

const PREFIX = "body.sara-ux.sara-ux.sara-ux.sx-v11.sx-v12";
const hud = (character, presentation) =>
  renderSaraHud(getSheetHudModel(character, getDerivedStats(character)), { presentation });
const hints = (markup) => (markup.match(/class="sara-hud__hint"/g) ?? []).length;

test("clickable bardic inspiration pips carry a hint on the actions screen only", () => {
  const scene = hud(aurelia, "scene");
  assert.match(scene, /data-action="bardic-set-current"/);
  assert.equal(hints(scene), 1);
  assert.match(scene, /<\/div>\s*<p class="sara-hud__hint">Нажмите на деление, чтобы указать остаток<\/p>/);
  assert.equal(hints(hud(aurelia, "task")), 0);
  assert.equal(hints(hud(aurelia, "header")), 0);
});

test("resources without clickable pips get no hint and no button segments", () => {
  for (const presentation of ["scene", "task", "header"]) {
    assert.equal(hints(hud(sara, presentation)), 0, presentation);
  }
  assert.doesNotMatch(hud(sara, "scene"), /role="button"/);
});

test("styles: clickable pips are taller on the actions screen and in the roll panel", () => {
  const css = readFileSync("styles/sara-ux-v12.css", "utf8");
  const has = ':has(.sara-hud__segments span[role="button"])';
  const rule = (selector) => {
    const start = css.indexOf(`${selector} {`);
    assert.ok(start >= 0, `missing rule: ${selector}`);
    return css.slice(start).match(/\{([^}]*)\}/)[1];
  };
  assert.match(rule(`${PREFIX} .sara-hud--scene .sara-hud__resource--ki .sara-hud__track${has}`), /height: 32px;/);
  assert.match(rule(`${PREFIX} .sara-hud--task .sara-hud__resource--ki .sara-hud__track${has}`), /height: 24px;/);
  assert.match(rule(`${PREFIX} .sara-hud__segments span[role="button"]`), /cursor: pointer;/);
  assert.match(rule(`${PREFIX} .sara-hud__hint`), /color: var\(--sx-muted\);/);
});
