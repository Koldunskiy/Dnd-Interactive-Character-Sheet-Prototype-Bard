import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../../styles/sara-ux-v11-combat.css", import.meta.url), "utf8");

function ruleBody(selectorPart) {
  const index = css.indexOf(selectorPart);
  assert.notEqual(index, -1, `rule not found: ${selectorPart}`);
  const open = css.indexOf("{", index);
  const close = css.indexOf("}", open);
  return css.slice(open + 1, close);
}

test("UX-FIX-ATTACK-BTN-01: the attack card is a dark card with an accent border, not a solid accent fill", () => {
  const body = ruleBody(".battle-home-action.battle-home-action--primary:not(:disabled)");
  assert.match(body, /background:\s*linear-gradient\(110deg,\s*var\(--sx-sel\),\s*var\(--sx-card\)\)/);
  assert.match(body, /border-color:\s*var\(--sx-accent\)/);
  assert.match(body, /color:\s*var\(--sx-text\)/);
  assert.match(body, /text-transform:\s*none/);
});

test("UX-FIX-ATTACK-BTN-01: the cost badge of a command row wraps inside its column", () => {
  const body = ruleBody(".battle-command-row > em { white-space: normal");
  assert.match(body, /white-space:\s*normal/);
  assert.match(body, /overflow-wrap:\s*anywhere/);
});

test("UX-FIX-ATTACK-BTN-01: quick command buttons keep a 9px vertical gap", () => {
  const body = ruleBody(".battle-quick-rolls > button");
  assert.match(body, /margin-bottom:\s*9px/);
});
