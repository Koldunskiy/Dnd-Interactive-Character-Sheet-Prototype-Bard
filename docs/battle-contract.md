# Общий боевой контракт листа

## Возможности и входные данные

- Наличие общей боевой модели определяется `capabilities.battleConsole` в дескрипторе персонажа.
- Состояние боя хранится в `state.battleConsole.current`.
- Фазы боя: `waiting`, `own-turn` и `paused`.
- Отметки хода находятся в `state.ui.turn`: `actionUsed`, `bonusActionUsed`, `reactionUsed`, `turnNumber`.
- Хиты находятся в `state.combat.hp`: `current`, `maxOverride`, `temp`.

## Ресурсы и HUD

- Ресурсы класса предоставляются контрактом `resources(character, derived)` модуля класса.
- Карточки боя отбираются по `showInMelee`; HUD отбирается по `showInHud`.
- Единица ячеек заклинаний задаётся `hudSlotUnit`; постоянный HUD листа задаётся `sheetHudAlways`.
- Общая модель листового HUD создаётся `getSheetHudModel` в `scripts/render/sara-hud.js`.

## Граница упаковки

Перенос `scripts/workspace/*` и `scripts/actions/*` монаха в модуль класса не выполнен и остаётся отдельным пакетом.
