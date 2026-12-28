# Процесс добавления персонажа

Документ ARCH-UNI-01. Описывает стандартный путь для персонажа, у которого уже есть модуль класса и ruleset. Персонажи из бандла - только образцы данных, в приложение их добавляют по этому процессу.

## Что делается данными, что кодом

- Данными (этот документ): персонаж с классом bard, artificer или generic и ruleset из `scripts/rules/ruleset-catalog.js`.
- Кодом (отдельная задача): новый класс (модуль в `scripts/classes/`), новый ruleset (расчёт в `scripts/rules/` и запись в `ruleset-catalog.js`, `derived-stats.js`), новая вкладка или возможность, новая тема. Для монахов (в том числе Alternate Monk v3.1.1) нужна волна ARCH-UNI-02: привязки перечислены в `docs/character-id-bindings.md`.
- Заготовка команды `npm run character:new` поддерживает только класс `generic` и ruleset `generic-2014`. Для bard и artificer берите за образец `data/character.js` и `data/edvin.js`.

## Шаги

1. Выберите постоянные `id` (латиница, цифры, дефисы), имя файла, тему из `teal-slate`, `wine-gold`, `steel-brass`.
2. Создайте заготовку: `npm run character:new -- --id <id> --name "<имя>" --class-name "<класс>" --subclass "<подкласс>" --level <1-20> --theme <тема>`. Команда создаёт `data/<файл>.js` и обновляет `scripts/character-manifest.generated.js`.
3. Заполните данные в `data/<файл>.js` по таблице соответствия ниже. Непроверенные факты помечайте `needsConfirmation: true`.
4. Положите портреты в `assets/` (видео mp4, постер webp; оригиналы в сборку не попадают) и пропишите `profile.media` (`type`, `src` вида `./assets/...`, `poster`, `alt`).
5. Обновите строку про `data/` в `docs/architecture.md`: список файлов и число (проверяет `tests/repo/repo-layout.test.mjs`).
6. Пересоберите манифест: `npm run character:build`. Проверьте: `npm run character:check`.
7. Запустите тесты: `node --test "tests/**/*.test.mjs"`.
8. Соберите web-копию (`npm run prepare:web`): файлы `data/*.js` и портреты из манифеста подхватываются сами.
9. Проверьте вручную: карточка выбора (портрет, уровень, эмблема), лист, сохранение и перезагрузка, телефон.

## Таблица соответствия: раздел билда - поле данных

| Раздел исходного билда | Поле данных |
| --- | --- |
| Имя, раса, класс, подкласс, уровень, мировоззрение | `profile` |
| Внешность, возраст, игрок, источник и версия билда | `profile` (`age`, `height`, `eyes`, `player`, `source`, `sourceVersion`) |
| Характеристики | `abilities` |
| Спасброски | `savingThrows` |
| Навыки (18 записей) | `skills` |
| Раса: скорость, языки, черты | `raceDetails` |
| Предыстория | `backgroundDetails` |
| Хиты, кость хитов, КД-добавки, владения | `combat` |
| Умения класса и расы | `classFeatures` |
| Оружие, броня, предметы, деньги | `inventory.items`, `inventory.currency` |
| Инструменты и языки | `proficiencies` |
| Заклинания | `spellcasting` (только если ruleset и класс считают заклинания; `generic-2014` слоты не считает) |
| Биография, привязанность, недостаток | `lore` |

## Метки достоверности

Факт, не подтверждённый источником, получает `needsConfirmation: true` в своей записи (предмет, умение, решение). Не придумывайте значения: пустое поле лучше выдуманного.

## Контракт записи манифеста

- Запись генерируется из экспорта `characterMeta = { exportName, descriptor }` модуля данных; вручную не пишется.
- Поля записи: `id`, `title` (из `profile.name`), `subtitle` (`класс · подкласс`), `level` (из `profile.level`), `media` (из `profile.media`), `exportName`, `load`, `descriptor`.
- `descriptor`: `storageKey`, `rulesetId`, `dataModule` (равен `data/<файл>.js`), `classModule`, `ui` (`shell`, `theme`), `capabilities`, `tabs`, `persistence` (`validator`, `schemaVersion`).
- `descriptor.rulesetId` входит в `scripts/rules/ruleset-catalog.js`; `profile.rulesetId`, если задан, равен ему. Неизвестный ruleset даёт ошибку `Unknown ruleset`.
- `descriptor.ui.theme` - одна из `THEME_IDS`.
- Эмблема карточки берётся из `classModule` (`bard`, `monk`, `artificer`), иначе общая.
- Вкладки и возможности согласованы: `techniques`, `spells`, `spellLibrary`, `infusions` включают соответствующие вкладки (проверяет `validateDescriptor`).

## Проверка готовности

- `npm run character:check` без ошибок.
- Полный набор тестов зелёный, снимки трёх встроенных персонажей не изменились.
- Строка про `data/` в `docs/architecture.md` актуальна.
- Файлы портретов существуют, пути в `profile.media` внутри `assets/`.
