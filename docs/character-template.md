# Шаблон добавления персонажа

## Обязательные пункты

- Выбрать постоянный `id`, `storageKey`, `rulesetId` и отображаемое имя.
- Добавить экспорт данных в `data/` и зарегистрировать модуль в `tools/prepare-web.mjs`.
- Добавить или зарегистрировать ruleset в `scripts/rules/` и ветку расчёта в `scripts/derived-stats.js`.
- Зарегистрировать персонажа в `CHARACTER_DESCRIPTORS`:
  - `defaults`;
  - `dataModule`;
  - `classModule`;
  - `ui.shell` и `ui.theme`;
  - `capabilities`;
  - `tabs`.
- Добавить вкладки в `index.html` только для объявленных в дескрипторе capabilities.
- Подключить portrait fallback: свой портрет по имени или буква имени без чужого изображения по умолчанию.
- Добавить derived-тесты, contract-тест и снимки profile/header и новых вкладок.
- Проверить, что legacy-снимки уже существующих персонажей не изменились.

## Регистрация ленивого персонажа

- Добавить запись в `scripts/character-manifest.js` с `id`, `title`, `subtitle`, `exportName`, `load` и `descriptor`.
- Добавить имя файла данных в `runtimeDataFiles` в `tools/prepare-web.mjs`.
- Для нового модуля класса зарегистрировать реализацию в `scripts/classes/registry.js`; реализовать `resources()` и, если нужны, `clampState` или `validateState`.
- Для предметов с особыми флагами добавить правила в `scripts/rules/item-rules.js`.
- Указать `persistence.validator` и `persistence.schemaVersion` в дескрипторе; валидировать дескриптор через `validateDescriptor`.

## Проверка готовности

- Хранилище не содержит правил без регистрации ruleset.
- Все `dataModule` присутствуют в runtime-манифесте.
- `techniques`, `spells`, `spellLibrary` и `infusions` согласованы с вкладками.
- Тест оболочки явно задаёт `ui.shell` и флаг оформления.

## Контракт записи манифеста

- Обязательные поля записи: `id`, `title`, `subtitle`, `load`, `descriptor`; имя экспорта данных - `exportName`.
- Необязательные поля карточки выбора: `level` (целое 1-20) и `media` (`type`, `src`, `poster`, `alt`). Они показываются до загрузки данных и должны совпадать с `profile.level` и `profile.media` в модуле данных.
- Эмблема карточки берётся из `descriptor.classModule` (`bard`, `monk`, `artificer`), иначе используется общая.
- `descriptor.rulesetId` должен входить в `scripts/rules/ruleset-catalog.js`; `defaults.profile.rulesetId`, если задан, равен `descriptor.rulesetId`.
- Неизвестный ruleset даёт ошибку `Unknown ruleset` в `getDerivedStats`. Персонаж без особых правил использует ruleset `generic-2014` и класс `generic`.
- `descriptor.ui.theme` - одна из `THEME_IDS` (`teal-slate`, `wine-gold`, `steel-brass`); проверяется в `registerManifestEntry`.
