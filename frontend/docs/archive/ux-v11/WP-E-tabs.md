# WP-E: вкладки "Техники", "Вещи", "Лор" (оформление)

Владение: `scripts/render/render-techniques.js`, `scripts/render/render-inventory.js`, `scripts/render/render-lore.js`, `styles/sara-ux-v11-tabs.css`, тесты из карты владения. Эталон: вкладки "Техники", "Вещи", "Лор" в `design/sara-unified-template-v11.html` (функции `drawTech`, `drawMine`, `drawCat`, `drawPrep`, `drawInv`, `drawLore`, стили `.chips`, `.tcard`, `.item`, `.step`, `.eq`, `.cntbox`, `.tbanner`, `.card`, `details.card`, `.ntop`, `.ned`, `mark`).

## Якоря (проверены)
- `render-techniques.js`: `renderTechniquesPanel`, `renderSaraTechniqueHud` (класс `sara-technique-hud`, `.hud`), `renderMineTechniqueRow`, `renderSaraPrepareList`, `renderSignatureSelects`, `renderTechniqueChoices`, `renderTechniqueCard` (классы `technique-card*`, `sara-chip`, `chip`, `technique-controls`).
- `render-inventory.js`: `renderInventoryPanel`, `renderSaraInventoryItemCard`, `renderInventoryItemCard`, `handleInventoryFilterClick`, `updateInventorySearchVisibility`; классы `inventory-item-card`, `inventory-main-button`, `inventory-equip-toggle`, `inventory-item-actions`, `inventory-item-edit`, `sara-details`.
- `render-lore.js`: `renderSaraLoreMarkup`, `renderSaraBiography`, `createNoteCard`, `renderNoteCards`, `renderLorePanel`; классы `sara-lore-*`, `card`, `grp`, `cnt`, `inner`, `lore-note-cards`.

## Что сделать
1. Применить оформление эталона к трём вкладкам только CSS-ом и минимальной правкой разметки (обёртки, классы, иконки): шапки вкладок (`.hud h1`), фильтры-чипы (скролл без полос), карточки техник и предметов, степпер количества, переключатель "Надето", строка кошелька и "Настроено N / 3", карточки лора (раскрывающиеся с поворотом стрелки), заметки, поиск, подсветка `mark`.
2. Иконки через `icon()` там, где сейчас глифы или текстовые символы (стрелки раскрытия оставить CSS-маской или `details` маркером, не emoji).
3. Хуки, `data-*`, поведение фильтров, поиска, правки заметок, замены техник не менять.
4. Все пустые состояния (`sara-empty-state`) оформить единообразно.
5. Анимации: раскрытие карточки (поворот стрелки по токенам), `sx-rise` для карточек при смене вкладки не добавлять.

## Не делать
Новые возможности вкладок; изменение данных, фильтров, заметок.

## Acceptance
1. Гейт: красные ровно прежние 2.
2. Новый `tests/ui/sara-v11-tabs.test.mjs`: у трёх вкладок сохраняются главные хуки (по существующим тестам вкладок); отсутствуют глифы-иконки вместо `icon()` в новой разметке; нет `undefined`; нет пустых `svg`.
3. Таблица изменённых утверждений старых тестов; нет файлов вне владения.
