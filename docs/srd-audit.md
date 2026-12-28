# Инвентаризация data/ (SRD-аудит, этап 1)

Отчёт сформирован скриптом `frontend/tools/audit-data.mjs` по тексту файлов `frontend/data/*.js`.
Вердикт "SRD / не SRD" отчёт не выносит: он показывает маркеры сторонних источников и значения полей источника. Сравнение с официальным списком SRD выполняет владелец.

## Сводка по файлам

| Файл | Байт | Строк | Маркеры (всего) | Упоминаний SRD | Значений source/book/origin |
| --- | --- | --- | --- | --- | --- |
| `artificer-spells.js` | 2599 | 14 | 13 | 0 | 0 |
| `bard-spells.generated.js` | 424254 | 4486 | 22 | 0 | 0 |
| `character.js` | 36418 | 765 | 2 | 0 | 6 |
| `edvin.js` | 20876 | 407 | 3 | 0 | 4 |
| `extra-spells.js` | 3774 | 64 | 1 | 0 | 1 |
| `monk-support-spells.js` | 3817 | 70 | 5 | 0 | 3 |
| `monk-techniques.js` | 35161 | 114 | 17 | 0 | 0 |
| `sara-lore.js` | 34268 | 256 | 0 | 0 | 0 |
| `sara.js` | 23964 | 268 | 6 | 0 | 6 |
| `spell-library.js` | 673 | 29 | 0 | 0 | 0 |

## artificer-spells.js

| Маркер | Совпадений |
| --- | --- |
| Player's Handbook | 11 |
| Mordenkainen | 2 |

Примеры (до трёх на маркер):

- phb, строка 2: `{ id: "shocking-grasp-2014", name: "Шокирующее прикосновение", originalName: "Shocking Grasp", level`
- phb, строка 3: `{ id: "fire-bolt-2014", name: "Огненный снаряд", originalName: "Fire Bolt", level: 0, school: "Вопло`
- phb, строка 4: `{ id: "catapult-2014", name: "Катапульта", originalName: "Catapult", level: 1, school: "Преобразован`
- mtof, строка 9: `{ id: "mordenkainens-faithful-hound-2014", name: "Верный пёс Морденкайнена", originalName: "Mordenka`

## bard-spells.generated.js

| Маркер | Совпадений |
| --- | --- |
| Xanathar's Guide | 10 |
| Tasha's Cauldron | 4 |
| Mordenkainen | 4 |
| Fizban's Treasury | 2 |
| Strixhaven | 2 |

Примеры (до трёх на маркер):

- xge, строка 1300: `"sourceBook": "XGE",`
- xge, строка 1417: `"sourceBook": "XGE",`
- xge, строка 1617: `"sourceBook": "XGE",`
- tce, строка 506: `"id": "tashas-hideous-laughter-2014",`
- tce, строка 508: `"originalName": "Tasha's Hideous Laughter",`
- tce, строка 2239: `"sourceBook": "TCE",`
- mtof, строка 3830: `"id": "mordenkainen-s-magnificent-mansion-2014",`
- mtof, строка 3832: `"originalName": "Mordenkainen's Magnificent Mansion",`
- mtof, строка 3907: `"id": "mordenkainen-s-sword-2014",`
- ftd, строка 1391: `"sourceBook": "FTD",`
- ftd, строка 2969: `"sourceBook": "FTD",`
- scc, строка 1273: `"sourceBook": "SCC",`
- scc, строка 1920: `"sourceBook": "SCC",`

## character.js

| Маркер | Совпадений |
| --- | --- |
| Player's Handbook | 1 |
| Mordenkainen | 1 |

Примеры (до трёх на маркер):

- phb, строка 101: `source: "Player’s Handbook",`
- mtof, строка 60: `source: "Mordenkainen’s Tome of Foes",`

Значения полей source/book/origin:

- `background`: 2
- `class`: 6
- `magical-secret`: 2
- `Mordenkainen’s Tome of Foes`: 1
- `Player’s Handbook`: 1
- `racial`: 3

## edvin.js

| Маркер | Совпадений |
| --- | --- |
| Player's Handbook | 2 |
| Mordenkainen | 1 |

Примеры (до трёх на маркер):

- phb, строка 48: `source: "Player’s Handbook 2014",`
- phb, строка 61: `source: "Player’s Handbook 2014",`
- mtof, строка 124: `"mordenkainens-faithful-hound-2014",`

Значения полей source/book/origin:

- `background`: 2
- `class`: 3
- `Edvin-Kholt-LSS-1.pdf`: 2
- `Player’s Handbook 2014`: 2

## extra-spells.js

| Маркер | Совпадений |
| --- | --- |
| Tasha's Cauldron | 1 |

Примеры (до трёх на маркер):

- tce, строка 8: `sourceBook: "TCoE",`

Значения полей source/book/origin:

- `magical-secret`: 2

## monk-support-spells.js

| Маркер | Совпадений |
| --- | --- |
| Tasha's Cauldron | 2 |
| laserllama / Alternate Monk | 3 |

Примеры (до трёх на маркер):

- tce, строка 45: `id: "summon-celestial-tce",`
- tce, строка 51: `description: "Поддерживающая запись для Conjure Previous Life. Summon Celestial TCE, только Defender`
- laserllama, строка 47: `source: "laserllama-expanded",`
- laserllama, строка 56: `source: "laserllama-core",`
- laserllama, строка 64: `source: "laserllama-core",`

Значения полей source/book/origin:

- `laserllama-core`: 2
- `laserllama-expanded`: 1
- `racial`: 3

## monk-techniques.js

| Маркер | Совпадений |
| --- | --- |
| Xanathar's Guide | 2 |
| Tasha's Cauldron | 1 |
| laserllama / Alternate Monk | 14 |

Примеры (до трёх на маркер):

- xge, строка 111: `{ id: "toll-the-dead-xge", name: "Toll the Dead", text: "Действие, 60 футов, V/S; спасбросок Мудрост`
- xge, строка 112: `{ id: "word-of-radiance-xge", name: "Word of Radiance", text: "Действие, 5 футов, V/M (священный сим`
- tce, строка 83: `technique("conjure-previous-life", "Conjure Previous Life", "Призыв прошлой жизни", 13, "action", "5`
- laserllama, строка 4: `rulesetId: "laserllama-alternate-monk-open-hand-snapshot-2026-10-29",`
- laserllama, строка 19: `sourceId: extra.sourceId ?? "laserllama-core",`
- laserllama, строка 68: `technique("divine-light", "Divine Light", "Божественный свет", 2, "passive", "—", "Выбор двух разных`

## sara.js

| Маркер | Совпадений |
| --- | --- |
| Player's Handbook | 2 |
| laserllama / Alternate Monk | 4 |

Примеры (до трёх на маркер):

- phb, строка 51: `source: "Player’s Handbook 2014",`
- phb, строка 95: `source: "Player’s Handbook 2014",`
- laserllama, строка 12: `className: "Монах (Alternate Monk)",`
- laserllama, строка 17: `rulesetId: "laserllama-alternate-monk-open-hand-snapshot-2026-10-29",`
- laserllama, строка 68: `{ name: "Просветлённые удары", level: 6, text: "Удары учитывают правила выбранного ruleset Alternate`

Значения полей source/book/origin:

- `all`: 1
- `background`: 2
- `class`: 2
- `Monsters of the Multiverse`: 2
- `Player’s Handbook 2014`: 2
- `racial`: 3
