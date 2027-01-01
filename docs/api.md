# API v0 (контракт)

Статус: черновик на подтверждение владельцем. Префикс `/api/v1`. Формат: JSON, UTF-8. Источник истины после реализации - OpenAPI; этот документ - контракт для параллельной разработки клиента и сервера.

Волны: **W1** - реализуется в волне 1; **W2** - контракт зафиксирован, реализация в волне 2.

## Общее

- Авторизация: `Authorization: Bearer <access_token>` (кроме `/auth/*`, `/health`).
- Идентификатор запроса: заголовок `X-Request-ID` (если не передан - создаётся сервером) возвращается в ответе и в теле ошибок.
- Формат ошибки:

```json
{"error": {"code": "version_conflict", "message": "Version is outdated", "request_id": "abc123", "details": {}}}
```

Коды: `validation_error` (422), `unauthorized` (401), `invalid_credentials` (401), `forbidden` (403), `not_found` (404), `method_not_allowed` (405), `username_taken` (409), `rate_limited` (429), `service_unavailable` (503), `internal_error` (500).

Сообщения `error.message` формирует сервер на английском языке; они предназначены разработчику. Клиенты показывают пользователю текст по `error.code`. Примеры сообщений в этом документе иллюстрируют формат.

## Авторизация (W1)

| Метод | Путь | Тело | Ответ |
| --- | --- | --- | --- |
| POST | `/auth/register` | `{"username","password"}` (username 3-32, латиница, цифры, `_`; пароль 10-128) | 201 `{"id","username"}` |
| POST | `/auth/login` | `{"username","password"}` | 200 `{"access_token","expires_in":900,"refresh_token"?}` |
| POST | `/auth/refresh` | cookie `__Host-refresh` (web) или `{"refresh_token","client":"mobile"}` | 200 как login; ротация refresh-токена |
| POST | `/auth/logout` | пусто | 204, refresh-семейство отзывается |

Режим выбирается заголовком `X-Client: web|mobile` (по умолчанию web). В режиме web refresh-токен приходит только в cookie, в теле его нет.

Логин (`username`): регистрация принимает только латиницу, цифры и `_` (3-32). При регистрации, входе и в ключе лимита запросов на вход логин приводится к единой форме: Unicode NFKC, затем `casefold`, затем снова NFKC; при входе пробелы по краям отбрасываются, пробелы внутри логина не допускаются. Поэтому регистр и Unicode-варианты написания (полноширинные буквы, знак Кельвина, `ß` и `ss`) указывают на одну учётную запись, а `username` в ответах - нормализованная форма.

Лимиты запросов: `POST /auth/login` и `POST /auth/register` ограничены скользящим окном 60 секунд по двум счётчикам, раздельным для каждого эндпойнта: по паре (IP, нормализованный логин) - 10 запросов (`AURELIA_AUTH_RATE_LIMIT_PER_MINUTE`) и по IP - 30 запросов (`AURELIA_AUTH_RATE_LIMIT_PER_IP_PER_MINUTE`). При превышении ответ 429 `rate_limited` с заголовком `Retry-After` (секунды); отклонённые запросы счётчик не увеличивают. Если хранилище лимитов (Redis) недоступно, `login` и `register` отвечают 503 `service_unavailable` с `Retry-After: 5`, запрос не обрабатывается. `refresh` и `logout` лимитов не имеют. IP клиента берётся из адреса соединения, заголовок `X-Forwarded-For` приложение не читает; доверие к прокси настраивается при развёртывании (см. ADR-006).

## Персонажи (W1)

Объект персонажа:

```json
{"id": "uuid", "client_key": "sara-velaris", "name": "Сара", "schema_version": 1,
 "version": 12, "change_seq": 4021, "data": {}, "updated_at": "2026-12-29T10:00:00Z", "deleted_at": null}
```

| Метод | Путь | Описание |
| --- | --- | --- |
| GET | `/characters?limit=50&offset=0` | Список (без `data`), только своих и не удалённых |
| POST | `/characters` | Создание: `{"id"?, "client_key"?, "name", "data"}`; если `client_key` уже есть у владельца - 200 с существующим (идемпотентный импорт); иначе 201 |
| GET | `/characters/{id}` | Полный объект |
| PUT | `/characters/{id}` | `{"base_version", "name"?, "data"}`; при `base_version != version` - 409 `version_conflict` с текущей версией в `details` |
| DELETE | `/characters/{id}` | Мягкое удаление, 204 |
| GET | `/characters/{id}/snapshots` | История версий (W2) |

Правила: `data` не может содержать поле `ui` (422). Чужой персонаж - 404 (не раскрывать существование).

## Синхронизация (реализовано в волне 3)

`POST /sync/push` и `GET /sync/pull` описаны в `docs/sync-protocol.md` (разделы 4-6 и 11). Заголовок `Idempotency-Key` (UUID) обязателен для push; без него или с неверным значением 400 `validation_error`. Тело push до 1 МБ (413 `payload_too_large`), до 100 изменений, до 200 операций в патче. Ответ pull: `{"items": [...], "next_cursor": n, "has_more": bool}`, параметры `cursor` (по умолчанию 0) и `limit` (100-500, по умолчанию 200); страница также ограничена размером записей (до 1 МиБ): `has_more` показывает, остались ли записи, а при `has_more = true` `next_cursor` равен `change_seq` последней записи страницы (ADR-007); удалённые персонажи приходят с `deleted: true` и `data: null`. Коды: `in_progress` (409), `idempotency_key_reuse` (422), `payload_too_large` (413); статусы изменений `applied`, `conflict`, `rejected` (коды `not_found`, `character_deleted`, `invalid_base_version`, `base_version_unknown`, `invalid_patch`, `concurrent_update`).

## Кампании (W2, контракт)

| Метод | Путь | Описание |
| --- | --- | --- |
| GET, POST | `/campaigns` | Список своих кампаний, создание (создатель - `dm`) |
| GET, POST | `/campaigns/{id}/members` | Участники; добавляет мастер |
| POST | `/campaigns/{id}/characters` | Привязать своего персонажа к кампании |
| GET | `/campaigns/{id}/characters` | Листы участников; для мастера - только чтение |

## Фоновые задачи (stretch)

`POST /characters/{id}/export/pdf` -> 202 `{"job_id"}`; `GET /jobs/{id}` -> `{"status": "queued|running|done|failed", "result_url"?}`.

## Эксплуатация (W1)

Служебные эндпойнты лежат в корне, без префикса `/api/v1`. `GET /health` -> 200 `{"status":"ok"}` (проверяет процесс). `GET /health/ready` -> 200 `{"status":"ready","database":"ok","redis":"ok"}` или 503 `{"status":"unavailable",...}` с полем `down` у недоступной зависимости (проверяет БД и Redis). `GET /metrics` -> формат Prometheus (W2).
