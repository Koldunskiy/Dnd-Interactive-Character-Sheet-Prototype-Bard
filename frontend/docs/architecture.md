# Архитектура репозитория

## Точка входа и модули

- `index.html` подключает точку входа `scripts/app.js`.
- `scripts/app.js` собирает приложение и импортирует рабочие модули.
- У не-monk листов (Аурелия, Эдвин) каждый коммит состояния перерисовывает только активную вкладку; остальные панели помечаются в `legacyDirtyPanels` и рисуются при открытии вкладки (`handleTabActivation`). У Сары то же делает `renderSaraTab`.
- `scripts/state.js` хранит состояние приложения.
- `scripts/storage.js` сохраняет и восстанавливает состояние листа.
- `scripts/derived-stats.js` содержит общие расчёты листа.
- `scripts/actions/` содержит действия приложения и SARA-действия.
- `scripts/battle/` содержит модель боя, сцены и реестр команд.
- `scripts/rolls/` содержит броски, результаты и обработку бросков спасения.
- `scripts/combat/` содержит логику атак и боевого помощника.
- `scripts/rules/` содержит основные правила и справочные данные правил.
- `scripts/workspace/` содержит фасад контроллера и слоистые модули рабочей области действий.
- `scripts/workspace/controller.js` является только фасадом 25 публичных экспортов; реализация вынесена в store, helpers, descriptors, queries, battle, incoming, rehydrate, view, input, submit, seeking, damage, gentling, commit, dispatch и lifecycle-модули.
- Локальные импорты слоёв идут только к более ранним модулям: `session-store` не импортирует workspace-модули.
- `scripts/render/` содержит рендер листа, боевой консоли и рабочих областей.
- `scripts/presentation/ru.js` содержит русскую презентационную локализацию.

## Данные

## Реестр персонажей и оболочки листа

- Дескрипторы персонажей находятся в `scripts/characters.js` в `CHARACTER_DESCRIPTORS`.
- Дескриптор содержит `id`, `defaults`, `storageKey`, `rulesetId`, `dataModule`, `classModule`, `ui`, `capabilities`, `tabs` и `persistence`.
- Ленивые персонажи объявляются в `scripts/character-manifest.js`; загрузка и регистрация выполняются через `scripts/character-registry.js`.
- Классовые определения находятся в `scripts/classes/`; контракт включает `resources()`, `clampState`, `validateState`, `hudSlotUnit` и `sheetHudAlways`.
- Правила предметов находятся в `scripts/rules/item-rules.js`; флаги предмета выбираются по `id`.
- Оформление листа строится на слоях Sara UX: v10, v11, v12 и bridge-мост.
- `ui.shell: "sheet"` включает единую оболочку персонажа; `ui.shell: "legacy"` сохраняет прежний вид.
- Атрибут `data-shell="sheet"`/`data-shell="legacy"` на `.page` задаёт общую CSS-оболочку листа вместо селектора по id Сары.
- Зарегистрированы Аурелия, Сара Веларис и Эдвин Хольт. Эдвин использует тему `steel-brass`.
- Нового персонажа следует добавлять по шаблону `docs/character-template.md`.

- `data/` содержит 10 рабочих JS-модулей данных: `character.js`, `sara.js`, `edvin.js`, `sara-lore.js`, `monk-techniques.js`, `monk-support-spells.js`, `artificer-spells.js`, `spell-library.js`, `bard-spells.generated.js` и `extra-spells.js`.
- Исходный и сгенерированный файлы заклинаний барда находятся в `tools/data-build/bard_spells_parsed.json` и `data/bard-spells.generated.js`.

## Стили

- В каталоге `styles/` находится 41 CSS-файлов.
- Порядок подключения базовых и Sara UX файлов в `index.html`: `fonts.css`, `tokens.css`, `reset.css`, `layout.css`, `components.css`, `tabs.css`, `profile.css`, `melee.css`, `spells.css`, `spell-library.css`, `inventory.css`, `utilities.css`, `responsive.css`, `characters.css`, `techniques.css`, `battle-console.css`, `action-workspace.css`, `theme-surfaces.css`, `sara-ui.css`, `preview-03.css`, `sara-ux-v10.css`, `sara-ux-bridge.css`, `sara-ux-lore.css`, `sara-ux-inventory.css`, `sara-ux-profile.css`, `sara-ux-techniques.css`, `sara-ux-combat.css`, `sara-ux-workspace.css`, затем UX-V11 `sara-ux-icons.css`, `sara-ux-motion.css`, `sara-ux-v11-combat.css`, `sara-ux-v11-profile.css`, `sara-ux-v11-attack.css`, `sara-ux-v11-commands.css`, `sara-ux-sheet-tab.css`, `sara-ux-v11-tabs.css`, затем `sara-ux-codex.css`, затем `sara-ux-grimoire.css`, затем `sara-ux-v12.css`, `sara-ux-rest.css`, `sara-ux-responsive.css`.
- Правила оформления Sara UX-V11 включаются флагом `<body class="sara-ux sx-v11">`; флаг ставится и снимается вместе с `sara-ux` функцией `syncSaraUxClass` в `scripts/app.js` только для `sara-velaris`.
- Откат UX-V11 выполняется одним отключением переключателя `document.body.classList.toggle("sx-v11", ...)` в `syncSaraUxClass`; существующие Sara UX-V10 стили остаются прежними.
- Иконки для новых шаблонов централизованы в `scripts/render/icons.js`; имя неизвестной иконки считается ошибкой модуля.
- Иконки `swords`, `shield`, `scroll`, `d20`, `heart`, `bag` переопределены картой `ICON_OVERRIDES` в `scripts/render/icons.js`; `ICON_PATHS` остаётся дословной копией шаблона. Файл `styles/sara-ux-codex.css` использует повышенную специфичность (6 x sara-ux) и подключается перед `sara-ux-v12.css`.
- Файл `styles/sara-ux-grimoire.css` (UX-VIS-03) задаёт оформление «Гримуар»: плашки с двойной рамкой, углубления, выступающие карточки, шкалу скруглений 12/8/4, фон из двух масок цвета акцента (`body::before`, `body::after`) и силуэт башен в шапке (`.topbar.card::after`). Файл использует повышенную специфичность (7 x sara-ux), подключается сразу после codex и откатывается удалением ссылки в `index.html`. Цвета угловых ромбов повторяют `--accent` трёх тем из `styles/tokens.css` и закреплены тестом.
- Шапка листа (`.topbar.card`) закреплена через `position: fixed` (`sara-ux-v12.css`), её место в потоке занимает `margin-top: var(--sx-head-full)` у `.app-layout`; `--sx-head-full` выставляет `syncHeadFootprint` в `scripts/render/sara-head.js` по высоте развёрнутой шапки, поэтому сжатие и разворачивание (`data-compact`: сжатие при прокрутке от max(24, min(140, диапазон/2)) px, разворот при 15 px и ниже; при диапазоне прокрутки меньше 48 px шапка не сжимается) не сдвигают содержимое. `--sx-head-h` равен видимой высоте шапки после анимации (пишется один раз по окончании сжатия или разворота, а не на каждый кадр), но на `body` обнулён в `sara-ux-codex.css`. Для липких блоков при сжатой шапке `sara-ux-v12.css` берёт `top` из `--sx-head-compact` (высота сжатой шапки, `sara-head.js` измеряет её заранее вместе с `--sx-head-full`; флаг `data-head-compact` на `body` переключается вместе с `data-compact`), поэтому блок не висит на высоте развёрнутой шапки, пока `--sx-head-h` ждёт окончания анимации. Кнопка «наверх» (`scripts/ui/scroll-top.js`, разметка `[data-scroll-top]` в `index.html`) стилизована в `sara-ux-codex.css`. 

## Правила механик листа

- Уровень персонажа нормализуется функцией `clampCharacterLevel` (`scripts/rules/core.js`): целое число от 1 до 20, дробная часть отбрасывается вниз, нечисловое значение даёт 1. Нормализация применяется в расчётах `scripts/derived-stats.js`, `scripts/rules/artificer.js` и `scripts/rules/alternate-monk.js`.
- Максимум хитов по формуле (если в листе нет `combat.hp.max` и `combat.hp.maxOverride`): на 1 уровне кость хитов плюс модификатор Телосложения (не меньше 1), на каждом следующем уровне среднее значение кости плюс модификатор Телосложения; прибавка за уровень не меньше 1 при любом модификаторе Телосложения. Та же прибавка применяется при смене уровня у листа с фиксированным максимумом хитов (`adjustFixedMaxHp` в `scripts/action-handlers.js`).
- Дуэлянт (`combat.fightingStyle.name` равно "Дуэлянт"): +2 к урону получает оружие, только если среди экипированного оружия ровно одно оружие ближнего боя и оно одноручное. Щит бонус не отменяет; второе оружие ближнего боя или двуручное оружие отменяют его. Экипированное дальнобойное оружие бонус не отменяет (решение владельца; в PHB 2014 условие строже: "no other weapons"). Расчёт находится в `getWeaponDerivedList` (`scripts/derived-stats.js`).
- Бардское вдохновение: срок восстановления считается от уровня. До 5 уровня вдохновение восстанавливается долгим отдыхом, с 5 уровня (Font of Inspiration, "Источник вдохновения") коротким или долгим. Сохранённое значение `combat.bardicInspiration.refresh` расчёт не использует. Флаг `derived.bardicInspiration.restoresOnShortRest` читает обработчик короткого отдыха; запись умения в `classFeatures` для восстановления не требуется.

## Отложено

- Временные ХП вне боя не реализованы; для них нет команды в приложении и требуется отдельное требование.
- Сохранение локального портрета между запусками отложено как Q-V11-01; аватар профиля Сары показывает букву имени.

## Тесты

- После разбиения тесты находятся в `tests/battle/`, `tests/workspace/`, `tests/ui/`, `tests/characters/`, `tests/regression/` и общих `tests/helpers/`.
- Профили боевых атак находятся в `tests/battle/attacks/`.
- Входящие боевые события находятся в `tests/battle/incoming/`.

## Сборка и публикация

- `tools/prepare-web.mjs` остаётся в `tools/`.
- `tools/get-fonts.ps1` остаётся в `tools/`.
- `tools/data-build/` содержит Python-сборщики карточек и библиотек заклинаний.
- `tools/print-sheets/` создаётся генераторами из `tools/data-build/` при запуске; PDF не коммитятся (`tools/**/*.pdf` в `.gitignore`).
- `integrations/telegram/` содержит Telegram-интеграцию и её README.
- Публикация web-копии выполняется без изменения рабочей структуры приложения в `scripts/`, `styles/`, `data/` и `index.html`.
- `.assetsignore` в корне исключает из раздачи Cloudflare (`wrangler.jsonc`, `assets.directory: "."`) всё, что не нужно приложению в рантайме: `tests/`, `tools/`, `docs/`, `design/`, `android/`, `integrations/`, `.github/` и служебные файлы корня. Приложению нужны только `index.html`, `bardfav-32.png`, `bardfav-192.png`, `scripts/`, `styles/`, `data/` и `assets/`.
- `docs/archive/` хранит завершённые рабочие пакеты (`docs/archive/ux-v11/`), `design/archive/` хранит старые эталоны оформления. Действующий эталон `design/sara-unified-template-v11.html` остаётся в `design/`: его читает `tests/ui/sara-v11-foundation.test.mjs`.
- Веб-шрифты - подмножества woff2 (`tools/subset-fonts.ps1`, проверка покрытия `tools/check_font_coverage.py`); TTF в `assets/fonts/` остаются для Python-генераторов печатных листов.
- `e2e/` содержит проверки Playwright (`npm run test:e2e`); они не входят в общий gate.

## Известные структурные проблемы

1. Базовый gate до UX-REPO-03a сохранялся: RED, 586 тестов, 584 пройдено, 2 упало.
2. Красные suites: `tests/battle/correction-wave.test.mjs` и `tests/battle/player-ux.test.mjs`.
