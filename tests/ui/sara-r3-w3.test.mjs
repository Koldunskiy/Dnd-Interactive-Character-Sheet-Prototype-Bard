import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("Sara action tab is named Действия while other characters keep Бой", () => {
  const presentation = readFileSync("scripts/render/shared/shell-presentation.js", "utf8");
  assert.match(presentation, /isBattleConsole \? "Действия" : "Бой"/);
});

test("profile stat tiles share the combat tile geometry", () => {
  const css = readFileSync("styles/sara-ux-v11-profile.css", "utf8");
  assert.match(css, /\.stats\.five \.stat \{[^}]*min-height: 82px;[^}]*padding: 8px 2px 7px;/);
});

test("ability rows use a three column grid with compact roll buttons", () => {
  const css = readFileSync("styles/sara-ux-v11-profile.css", "utf8");
  assert.match(css, /grid-template-columns: minmax\(0, 1fr\) 76px 76px;/);
  assert.match(css, /\.profile-ability-roll b \{ font-size: 24px;/);
});

test("outside screen announces the quick check group", () => {
  const source = readFileSync("scripts/render/render-battle-console.js", "utf8");
  assert.match(source, /outside-quick-rolls__title">Быстрые проверки</);
});
