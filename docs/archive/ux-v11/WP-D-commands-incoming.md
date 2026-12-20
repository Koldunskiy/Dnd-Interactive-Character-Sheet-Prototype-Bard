# WP-D: входящая атака, броски, отдых и прочие формы рабочей панели

Владение: `scripts/render/render-incoming-workspace.js`, `scripts/render/render-command-workspace.js`, `styles/sara-ux-v11-commands.css`, тесты из карты владения. Эталон: панели "По мне атакуют", "Бросок", "Отдых" в `design/sara-unified-template-v11.html` (функции `drawP`, `drawRest`, стили `.sheet`, `.cgrid`, `.result`, `.tbox`, `.warn`, `.linkbtn`).

## Якоря (проверены)
- `render-incoming-workspace.js`: `renderIncomingWorkspace(session, state)` возвращает части header/body/footer; стадии `outcome` (кнопки `incoming-hit`, `incoming-miss`, `incoming-cancel`), `source` (`incoming-source-melee|projectile|spell`, `incoming-back`, `incoming-cancel`), `miss-response`, `damage` (поле `incomingDamage` type=number, `incoming-apply-damage`, `incoming-open-deflect`, `incoming-spell-save`, `incoming-spell-damage`, `incoming-back`, `incoming-cancel`), `deflect` и др. Вспомогательные: `button(action, label, attrs)`, `field`, `renderIncomingPreview`, `renderIncomingReplyHitControls`, `renderIncomingReplyDamageControls`, `renderIncomingCatchControls`, `renderIncomingSaveFooter`, `renderConcentrationBlock`. Классы: `incoming-workspace`, `incoming-workspace__heading`, `incoming-workspace__actions`, `incoming-big-button`, `incoming-event__armor-class`, `incoming-save-head`, `incoming-damage-basis`.
- `render-command-workspace.js`: `renderCommandWorkspace`, `renderCommandForm`, `renderRollResult`, `renderCharacterRollFooter`, `renderRollFooter`, `renderWorkspaceRollPreview`, `renderWorkspaceConsequencePreview`, `rollOutcomeButtons`, формы потока отдыха (`renderRestReplacementSubchoices`, `updateRestReplacementSubchoices`, `renderWorkspaceHitDiePreview`), лечение и кошелёк, зелье (`renderWorkspacePotionPreview`, `renderWorkspaceExternalHealingPreview`, `renderWorkspaceCurrencyPreview`).
- Хост панели (`scripts/workspace/host.js`, `renderWorkspaceHost({header, body, footer, ...})`) принимает готовую разметку: чужой файл, не править.

## Что сделать
1. Входящая атака, убрать дубли и сжать: сейчас на стадиях `source`, `miss-response`, `damage` в подвале одновременно стоят "Назад" и "Отмена" (и в шапке рабочей панели есть закрытие). Новый вид: в шапке слева одна текстовая кнопка "Назад" (иконок вне набора WP0 не добавлять), подвал содержит только основные действия стадии. Все прежние `data-workspace-action` (`incoming-back`, `incoming-cancel`) остаются в разметке и работают тем же обработчиком: допустимо вынести их в шапку или в вторичную ссылку, но не удалять и не менять смысл (отмена несохранённого ввода сохраняет подтверждение). Там, где "Назад" не применим (например, прямой урон `draft.mode === "direct-damage"`), остаётся одна "Отмена". Добавить полоску шагов (3 сегмента, `aria-hidden`, текущий мигает `sx-pulse`) по эталону `.steps`.
2. Стадия урона: КД, поле урона (число, как сейчас), типы урона НЕ добавлять, блок "ХП до -> после" из существующего `renderIncomingPreview`, кнопка "Принять урон" главная, "Отразить" вторичная. Стадия "Попал/Мимо": крупные кнопки, вердикт блоком (цвет danger при попадании).
3. Бросок (панель `character-roll`): сетка к20 `.d20` по эталону, режимы броска, предпросмотр "к20 + модификатор = итог", исход (успех/провал/неизвестно), блок "Дух спокойствия" в стиле `.tbox`, блок урона эффекта, кнопка "Записать" главная. Логику не менять.
4. Отдых (`completed-rest`): оформление формы записи (кости хитов, предпросмотр лечения, предложение замены техники) по эталону `drawRest` (блоки результата, сетка граней кости хитов, кнопки). Состояния и тексты ошибок сохранить.
5. Остальные формы (зелье, внешнее лечение, кошелёк, лечение): единый вид полей и кнопок, `.result`, `.warn`.
6. CSS в `styles/sara-ux-v11-commands.css`; анимации: `sx-up` не применять (хост выезжает собственным механизмом, если он есть: не менять), `sx-pop` для итоговых чисел при изменении, `sx-rise` для блоков стадии при смене стадии.

## Не делать
Правки логики стадий, `scripts/workspace/*`, `host.js`, расчётов, `scripts/actions/*`; новые стадии; перенос данных.

## Acceptance
1. Гейт: красные ровно прежние 2.
2. Новый `tests/ui/sara-v11-commands.test.mjs`: на стадиях `source`, `miss-response`, `damage` в разметке подвала нет одновременно "Назад" и "Отмена" как двух соседних кнопок (допустимо, что одно действие вынесено в шапку), при этом оба `data-workspace-action` есть и обрабатываются существующим обработчиком (проверить тестом существующего обработчика, как это делают тесты в `tests/battle/incoming/*`); полоска шагов присутствует; предпросмотр бросок и исход сохраняют значения; нет `undefined`.
3. Старые тесты `tests/battle/incoming/*` обновлять только в части подачи (расположение кнопок), с таблицей "было / стало / почему".
4. Нет файлов вне владения.
