# WP0: основа (выполняется первым, последовательно)

Ветка: `pilot/sara-v11` (общая). Видимых изменений интерфейса нет, кроме включения флага `sx-v11` (пока без правил).

## Факты
- Стили Сары: `styles/sara-ux-*.css`, подключены в `index.html` после `styles/preview-03.css`; последний сейчас `styles/sara-ux-workspace.css`.
- `tests/ui/sara-ux-cascade.test.mjs`: список `cssFiles`; для каждого файла из списка все верхнеуровневые селекторы должны начинаться с `body.sara-ux.sara-ux.sara-ux` (или `:root[data-theme="teal-slate"] body.sara-ux.sara-ux.sara-ux`), запрещены старые var и hex. `@keyframes` тест пропускает.
- `scripts/app.js`, функция `syncSaraUxClass`: сейчас `document.body.classList.toggle("sara-ux", Boolean(page) && page.dataset.screen === "sheet" && page.dataset.characterId === "sara-velaris")`.
- Мост переменных: `styles/sara-ux-bridge.css`, блок `body.sara-ux.sara-ux.sara-ux{--sx-bg:var(--bg);...}`.
- `tools/prepare-web.mjs` собирает `styles/**/*.css` и `scripts/**/*.js` рекурсивно: править не нужно.

## Что сделать
1. `styles/tokens.css`: в блок `:root` (без `data-theme`, чтобы значения были при любой теме) добавить `--hp:#d77989; --ki:#73c9cb; --ease-out:cubic-bezier(.22,1,.36,1); --t-fast:120ms; --t-med:220ms; --t-slow:320ms;`. Проверить отсутствие конфликтов имён (поиск по `styles/` и `scripts/`).
2. `styles/sara-ux-bridge.css`: в блок `body.sara-ux.sara-ux.sara-ux{...}` добавить `--sx-hp:var(--hp); --sx-ki:var(--ki); --sx-ease:var(--ease-out); --sx-t1:var(--t-fast); --sx-t2:var(--t-med); --sx-t3:var(--t-slow);`. Больше ничего в этом файле не менять.
3. `scripts/render/icons.js` (ES-модуль без побочных эффектов):
   - `export const ICON_PATHS` имя -> внутренняя разметка svg. Источник: константа `ICN` в `design/sara-unified-template-v11.html`, 24 имени: heart, ki, shield, fist, wind, react, d20, user, swords, bag, scroll, cam, dots, check, moon, log, flag, drop, wrench, save, timer, close, plus, minus. Копировать дословно.
   - `export const ICON_NAMES = Object.freeze(Object.keys(ICON_PATHS))`.
   - `export function icon(name, { size = "md", className = "" } = {})` возвращает `<svg class="i i--${size}${className ? " " + className : ""}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${paths}</svg>`. Размер только "sm" | "md" | "lg"; неизвестное имя бросает `Error("Unknown icon: ...")`; `className` проверяется регулярным выражением `/^[A-Za-z0-9_ -]*$/`, иначе ошибка.
4. `styles/sara-ux-icons.css` (флаг и префикс на каждом селекторе: `body.sara-ux.sara-ux.sara-ux.sx-v11 ...`):
   - `svg.i{width:20px;height:20px;stroke:currentColor;fill:none;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round;flex:none}`, `svg.i.i--sm{16px}`, `svg.i.i--lg{24px}`.
   - Универсальное правило `[data-ic]::before` (маска с `currentColor`, размер 1.05em) и по правилу `[data-ic="<имя>"]::before{--m:url("data:image/svg+xml,...")}` для каждого из 24 имён. Готовые строки взять из блока `[data-ic="..."]::before` в `<style>` эталона и добавить префикс.
5. `styles/sara-ux-motion.css` (префикс на всех селекторах): `@keyframes` с префиксом `sx-`: sx-rise, sx-up, sx-fade, sx-pulse, sx-flash, sx-pop, sx-selpop, sx-ind, sx-toast (тела из эталона: rise, up, fade, pulse, flash, npop, selpop, ind, toast). Блок `@media (prefers-reduced-motion:reduce){body.sara-ux.sara-ux.sara-ux.sx-v11 *,...::before,...::after{animation:none!important;transition-duration:1ms!important}}`. Правила применения не добавлять.
6. Пять пустых файлов с комментарием-шапкой: `styles/sara-ux-v11-combat.css`, `-profile.css`, `-attack.css`, `-commands.css`, `-tabs.css`.
7. `index.html`: подключить после `styles/sara-ux-workspace.css` в порядке: icons, motion, v11-combat, v11-profile, v11-attack, v11-commands, v11-tabs.
8. `scripts/app.js`, только `syncSaraUxClass`: добавить `document.body.classList.toggle("sx-v11", <то же условие>)`. Больше в app.js ничего не менять.
9. `tests/ui/sara-ux-cascade.test.mjs`: добавить в `cssFiles` все 7 новых css. Остальное не ослаблять.
10. Новый `tests/ui/sara-v11-foundation.test.mjs`:
    a) `ICON_PATHS` совпадает с `ICN` из эталона (разбор: регулярное выражение по `const ICN=` до `;`, `JSON.parse`), 24 имени;
    b) `icon("heart")` содержит `<path`, не содержит `undefined`; `size:"lg"` даёт `i--lg`; неизвестное имя, размер `"xl"` и className со спецсимволами бросают;
    c) для каждого имени есть правило `[data-ic="..."]` в `sara-ux-icons.css`;
    d) `index.html` подключает 7 файлов в указанном порядке после `sara-ux-workspace.css`;
    e) в `sara-ux-motion.css` есть все 9 `sx-` keyframes и блок `prefers-reduced-motion`;
    f) `tokens.css` содержит 6 новых токенов в блоке `:root` без `data-theme`;
    g) `syncSaraUxClass` ставит и снимает `sx-v11` вместе с `sara-ux` (по тому, как это уже тестируется для `sara-ux`; если такого теста нет, проверить исходник регулярным выражением).

## Запрещено
Менять существующие правила `sara-ux-*.css` (кроме п.2), `design/*`, `package*.json`, `tools/`, `data/`; вызывать `icon()` из существующих модулей; трогать Аурелию.

## Acceptance
Гейт: 586 тестов на базе плюс новые тесты пакетов, красные ровно 4 базовых: `correction-wave.test.mjs:152`, `player-ux.test.mjs:22`, `sara-ux-v10-inventory.test.mjs:86`, `ux-t2-inventory.test.mjs:88`; `sara-ux-cascade` зелёный; новый тест зелёный; визуально ничего не меняется (правил в v11-файлах нет).

## Stop
Конфликт имён токенов; сработал тест запрещённых hex на новых css; нет `ICN` в эталоне или в нём не 24 имени; `syncSaraUxClass` отличается от описания.
