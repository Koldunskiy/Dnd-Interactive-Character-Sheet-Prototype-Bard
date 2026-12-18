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

## Проверка готовности

- Хранилище не содержит правил без регистрации ruleset.
- Все `dataModule` присутствуют в runtime-манифесте.
- `techniques`, `spells`, `spellLibrary` и `infusions` согласованы с вкладками.
- Тест оболочки явно задаёт `ui.shell` и флаг оформления.
