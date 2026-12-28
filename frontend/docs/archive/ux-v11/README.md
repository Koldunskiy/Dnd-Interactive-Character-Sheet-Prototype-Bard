# UX v11 для Сары: общий план и правила (читать первым)

Статус: READY. Автор плана: оркестратор (чат Perplexity). Исполнитель: Copilot-координатор и субагенты по AGENTS.md.

## 1. Цель
Перенести оформление и поведение из эталона `design/sara-unified-template-v11.html` в приложение для персонажа Сары (`profile.id === "sara-velaris"`, тема `teal-slate`). Аурелия (`wine-gold`) НЕ меняется.

## 2. Источники истины
- Эталон оформления и сценариев: `design/sara-unified-template-v11.html` (читать целиком; в нём `<style>` с готовым CSS, константа `ICN` с иконками, `<script>` с демонстрационной логикой).
- Логика приложения (состояние, записи, правила) остаётся как есть. JS эталона в проект НЕ переносить: он демонстрационный.
- Принятые решения пользователя по эталону (D-V11): шапка боя с карточками ХП и Ци, ци сегментами; плитки КД, Приёмы, Скорость, Иниц., Реакция; кнопки ХП с иконками; нет дубля "Перемещение 50 фт"; пассивные чувства (восприятие, проницательность, расследование) вверху профиля; карточки расы, предыстории, умений заполнены; "Править" работает как режим правки профиля; натуральные 20 и 1 показываются как КРИТ и ПРОМАХ без прибавления бонуса; выбор техники после попадания с отработанным ударом по умолчанию; вне боя: быстрые броски, отдых, умения, расовые заклинания, без дублей "Вещи" и "Техники"; "Назад/Отмена" во входящей атаке без дублей.
- Вне объёма (OOS-V11): запись "Временные ХП" вне боя (в приложении нет команды, нужно отдельное требование Q-V11-02); сохранение локального портрета между запусками (Q-V11-01); переименование модулей workspace; Аурелия.

## 3. Флаг и правила CSS
- Весь новый CSS включается классом `sx-v11` на `<body>` (его ставит `syncSaraUxClass` в `scripts/app.js`, см. WP0). Без класса вид прежний (откат одним действием).
- Каждый верхнеуровневый селектор нового CSS начинается с `body.sara-ux.sara-ux.sara-ux.sx-v11` (это совместимо с тестом `tests/ui/sara-ux-cascade.test.mjs`: он требует префикс `body.sara-ux.sara-ux.sara-ux`). Пример: `body.sara-ux.sara-ux.sara-ux.sx-v11 .sara-hud__resource{...}`.
- Цвета только через переменные. Запрещено: `var(--bg)`, `var(--card)`, `var(--card2)`, `var(--line)`, `var(--text)`, `var(--muted)`, `var(--gold)`, `var(--gold2)`, `var(--wine)`, `var(--wine2)`, `var(--ok)`, `var(--bad)` (в sara-ux файлах), и hex из списка теста (#000, #d6ae60, #090607 и др.). Новые hex не использовать вообще.
- Соответствие переменных эталона и проекта:

| Эталон | Проект |
|---|---|
| --bg | var(--sx-bg) |
| --bg-el, --card | var(--sx-card) |
| --bg-deep, --field | var(--sx-field) |
| --card2, --s3 | var(--sx-card2) |
| --line | var(--sx-line) |
| --line2 | var(--line-strong) |
| --text | var(--sx-text) |
| --strong | var(--text-strong) |
| --muted | var(--sx-muted) |
| --accent | var(--sx-accent) |
| --accent-s | var(--sx-accent2) |
| --accent-b | var(--sx-primary2) |
| --sel | var(--sx-sel) |
| --on-accent | var(--sx-on-accent) |
| --danger | var(--accent-tertiary) |
| --danger-t | var(--sx-danger-text) |
| --danger-bg | var(--sx-danger-bg) |
| --ok | var(--sx-ok) |
| --warn | var(--sx-warn) |
| --hp / --ki | var(--sx-hp) / var(--sx-ki) (создаёт WP0) |
| --ease, --t1, --t2, --t3 | var(--sx-ease), var(--sx-t1), var(--sx-t2), var(--sx-t3) (создаёт WP0) |

- Иконки: только через `icon(name)` из `scripts/render/icons.js` (создаёт WP0) или `data-ic` в CSS. Неизвестное имя бросает ошибку (так и должно быть). Эмодзи и символы вместо иконок не использовать.
- Анимации: только классы и keyframes `sx-*` из `styles/sara-ux-motion.css`; длительности из токенов; `prefers-reduced-motion` уже отключает всё (не дублировать).

## 4. Неприкосновенное (инварианты)
1. Не менять существующие `id`, `data-*`, `aria-*`, `role`, имена `name` у полей и `data-workspace-action`. Новая разметка может добавлять классы, обёртки и атрибуты.
2. Не менять модули логики: `scripts/actions/*`, `scripts/battle/*` (кроме явно указанного), `scripts/workspace/*` (кроме явно указанного), `scripts/state.js`, `scripts/storage.js`, `scripts/derived-stats.js`, `scripts/rules/core.js`. Если для пункта нужна правка логики, остановить пункт и записать в `docs/archive/ux-v11/requests/<пакет>.md` точный фрагмент и вопрос.
3. Тесты: утверждения, которые проверяют именно меняющуюся подачу (текст кнопки, порядок блоков, наличие дублей), разрешено обновлять минимально; вести таблицу "было / стало / почему" в отчёте. Нельзя удалять покрытие, ослаблять проверки логики и ставить пропуски. Новые поведенческие пункты получают новые тесты.
4. Ничего не удалять из старых CSS (очистка отдельной будущей волной). Новое только в файлах пакета.
5. Не добавлять зависимости, не менять `package*.json`, `tools/`, `data/` (кроме явно указанного в WP-B).

## 5. Карта владения файлами (без пересечений)
| Пакет | Файлы кода | CSS | Тесты |
|---|---|---|---|
| WP0 основа (сначала, последовательно) | `scripts/render/icons.js`, `scripts/app.js` (только `syncSaraUxClass`), `index.html`, `styles/tokens.css`, `styles/sara-ux-bridge.css` | `sara-ux-icons.css`, `sara-ux-motion.css`, пустые `sara-ux-v11-{combat,profile,attack,commands,tabs}.css` | `tests/ui/sara-ux-cascade.test.mjs` (список), `tests/ui/sara-v11-foundation.test.mjs` |
| WP-A оболочка боя | `scripts/render/sara-hud.js`, `scripts/render/render-battle-console.js` | `sara-ux-v11-combat.css` | `tests/battle/sara-hud.test.mjs`, `tests/ui/ux-t5a-combat-hud.test.mjs`, `tests/ui/sara-ux-v10-combat.test.mjs`, новый `tests/ui/sara-v11-combat.test.mjs` |
| WP-B профиль | `scripts/render/render-profile.js`, `scripts/rules/reference.js` | `sara-ux-v11-profile.css` | `tests/ui/ux-t1-profile.test.mjs`, `tests/ui/sara-ux-v10-profile.test.mjs`, `tests/ui/a1-background-proficiencies.test.mjs`, новый `tests/ui/sara-v11-profile.test.mjs` |
| WP-C атака | `scripts/render/render-attack-workspace.js`, `scripts/render/workspace-inputs.js`, `scripts/render/technique-application-form.js` | `sara-ux-v11-attack.css` | `tests/ui/ux-t5b-combat-workspace.test.mjs`, `tests/workspace/*attack*`, новый `tests/ui/sara-v11-attack.test.mjs` |
| WP-D входящая, броски, отдых | `scripts/render/render-incoming-workspace.js`, `scripts/render/render-command-workspace.js` | `sara-ux-v11-commands.css` | `tests/battle/incoming/*`, `tests/workspace/command-workspace.test.mjs`, новый `tests/ui/sara-v11-commands.test.mjs` |
| WP-E вкладки | `scripts/render/render-techniques.js`, `scripts/render/render-inventory.js`, `scripts/render/render-lore.js` | `sara-ux-v11-tabs.css` | `tests/ui/ux-t2-inventory.test.mjs`, `ux-t3-techniques`, `ux-t4-lore`, `sara-ux-v10-{inventory,techniques,lore}.test.mjs`, новый `tests/ui/sara-v11-tabs.test.mjs` |
| WP-Z интеграция (в конце, последовательно) | `docs/architecture.md`, `AGENTS.md` (карта), итоговые проверки | | |

Если пакету нужно изменить файл другого пакета, он НЕ правит его, а пишет запрос в `docs/archive/ux-v11/requests/<пакет>.md`; запрос выполняет координатор при интеграции.

## 6. Протокол исполнения
Роли по AGENTS.md: `coordinator` (основной агент), `implementer` (правки), `reviewer` (только чтение), `researcher` (только чтение).
Фаза 0. Координатор читает этот файл и все WP, создаёт ветку `pilot/sara-v11`, записывает базовый результат гейта (586 тестов до добавления новых пакетов, 4 известных красных: `correction-wave.test.mjs:152`, `player-ux.test.mjs:22`, `sara-ux-v10-inventory.test.mjs:86`, `ux-t2-inventory.test.mjs:88`). Эти четыре красных не чинить.
Фаза 1. `implementer` выполняет WP0 на `pilot/sara-v11`, `reviewer` проверяет, коммит.
Фаза 2 (параллельно). Координатор запускает 5 субагентов-`implementer` (A, B, C, D, E). Каждому нужна отдельная рабочая копия, чтобы незавершённые правки соседей не ломали его тесты: `git worktree add ../<repo>-v11-<x> -b pilot/sara-v11-<x> pilot/sara-v11` (x = a..e). Если worktree недоступен, работать в одной копии, но тогда субагенты только правят файлы, а гейт после каждого пакета запускает один координатор. Каждый субагент коммитит ТОЛЬКО в свою ветку, только файлы своего пакета, добавляя их по явным путям. Параллельно к каждому implementer подключается `reviewer`, который проверяет дифф ветки по WP-документу и этой карте владения.
Фаза 3. Координатор вливает ветки по одной в `pilot/sara-v11` (порядок A, B, C, D, E; файлы не пересекаются), после каждой запускает гейт через навык `validate-python`. Конфликт слияния: остановиться и доложить, самому не разрешать.
Фаза 4. `implementer` выполняет WP-Z. Итоговый гейт.
Пуш и PR только по прямой просьбе пользователя.

## 7. Формат отчёта (каждого пакета и итогового)
Три списка по AGENTS.md: "сделано и проверено" (команда, результат), "сделано, но не проверено" (почему), "не сделано". Плюс: таблица изменённых утверждений тестов, список запросов в `docs/archive/ux-v11/requests/`, список файлов (с проверкой, что нет файлов вне владения).

## 8. Общие условия остановки
Остановить затронутый пункт и записать точный фрагмент и вопрос, если: код существенно отличается от описания в WP; нужна правка логики или чужого файла; тест запрещённых переменных или hex срабатывает; нет данных в `design/sara-unified-template-v11.html`. Не начинать общий повторный разбор проекта: у каждого WP есть якоря.
