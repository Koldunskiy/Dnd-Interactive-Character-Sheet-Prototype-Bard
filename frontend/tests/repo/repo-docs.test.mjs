import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const rootRead = (file) => fs.readFileSync(path.resolve("..", file), "utf8");
const rootExists = (file) => fs.existsSync(path.resolve("..", file));
const FENCE = new RegExp("`{3}mermaid", "g");

test("WAVE-A: README keeps the required sections and the demo link", () => {
  const readme = rootRead("README.md");
  for (const heading of [
    "## Демо",
    "## Роль и процесс",
    "## Что внутри",
    "## Структура",
    "## Запуск и проверка",
    "## Документы",
    "## Лицензия"
  ]) {
    assert.ok(readme.includes(heading), heading);
  }
  assert.ok(
    readme.includes("https://koldunskiy.github.io/Dnd-Interactive-Character-Sheet-Prototype-Bard/")
  );
});

test("WAVE-A: every relative link in the README resolves to a file", () => {
  const readme = rootRead("README.md");
  const links = [...readme.matchAll(/\]\(((?!https?:|#)[^)]+)\)/g)].map((match) => match[1]);
  assert.ok(links.length >= 8);
  for (const link of links) {
    assert.ok(rootExists(link), `README link does not resolve: ${link}`);
  }
});

test("WAVE-A: the architecture document has two diagrams, a status split and decisions", () => {
  const text = rootRead("docs/architecture.md");
  assert.ok((text.match(FENCE) ?? []).length >= 2);
  for (const heading of [
    "## Контекст и цели",
    "## Компоненты",
    "## Поток синхронизации",
    "## Состояние реализации",
    "## Решения и ограничения"
  ]) {
    assert.ok(text.includes(heading), heading);
  }
});

test("WAVE-A: the AI log records the first two platform waves", () => {
  const log = rootRead("docs/ai-log.md");
  assert.match(log, /WAVE1 L1\+L2/);
  assert.match(log, /WAVE1-FIX/);
  assert.match(log, /ARCH-UNI-01 P1/);
});
