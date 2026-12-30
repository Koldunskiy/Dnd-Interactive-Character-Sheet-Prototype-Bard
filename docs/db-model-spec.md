# Спецификация моделей БД (v0)

Статус: черновик на подтверждение владельцем. Изменения относительно ТЗ 3.4 помечены «Изм.». Любое изменение схемы - через ADR (ТЗ 2.3).

## Таблицы

| Таблица | Поля | Заметки |
| --- | --- | --- |
| `users` | `id uuid pk`, `username text unique not null`, `password_hash text not null`, `created_at timestamptz` | Изм.: вход по логину вместо email (решение D10). Хэш argon2id |
| `refresh_tokens` | `id uuid pk`, `user_id fk`, `family_id uuid`, `token_hash text unique`, `expires_at`, `revoked_at null`, `replaced_by uuid null`, `created_at` | Изм.: новая таблица, ADR-005. Индексы `(user_id)`, `(family_id)` |
| `characters` | `id uuid pk`, `owner_id fk`, `client_key text null`, `name text`, `schema_version int`, `data jsonb`, `version int not null default 1`, `change_seq bigint not null`, `updated_at`, `deleted_at null` | Изм.: `client_key`, `schema_version`. Уникально `(owner_id, client_key)` where not null. Индекс `(owner_id, change_seq)`. `change_seq` из `sequence characters_change_seq` |
| `character_snapshots` | `id`, `character_id fk`, `version int`, `data jsonb`, `created_at` | Уникально `(character_id, version)`. Нужны для трёхстороннего слияния и отката |
| `applied_ops` | `op_id uuid pk`, `character_id fk`, `version int`, `created_at` | Изм.: новая таблица, ADR-003. Очистка по TTL 24 часа |
| `idempotency_keys` | `key text`, `user_id fk`, `request_hash text`, `status text` (`in_progress`, `done`), `response jsonb null`, `created_at` | Первичный ключ `(user_id, key)`. TTL 24 часа |
| `campaigns` | `id uuid pk`, `owner_id fk`, `title`, `created_at` | Волна 2 (E2-07) |
| `campaign_members` | `campaign_id fk`, `user_id fk`, `role` (`dm`, `player`) | Уникально `(campaign_id, user_id)`. Индекс `(user_id)`. Волна 2 |
| `campaign_characters` | `campaign_id fk`, `character_id fk` | Изм.: новая таблица, нужна для доступа мастера к листам. Волна 2 |
| `job_failures` | `id`, `task_name`, `payload jsonb`, `error text`, `attempts int`, `created_at` | Dead-letter (E3-08). Миграция 0003 |

## Правила

- Все внешние ключи с `ON DELETE` по смыслу (владелец удалён - данные удаляются или обезличиваются, решение в ADR при реализации).
- Мягкое удаление листа: `deleted_at`, `version += 1`, новый `change_seq`.
- Миграции Alembic обратимы (`upgrade` и `downgrade`).
- `data` не содержит поля `ui`. Валидация листа на первом этапе - проверка конверта (`schema_version`, обязательные ключи `profile.id`, `profile.level`, `abilities`, `combat`, `inventory`); полные схемы по классам - позже.

## Владельцы файлов (для параллельной реализации)

| Задача | Файлы |
| --- | --- |
| B2 (авторизация, ошибки, логи) | `backend/app/models/user.py`, `backend/app/models/refresh_token.py`, `backend/app/api/auth.py`, `backend/app/core/security.py`, `backend/app/core/errors.py`, `backend/app/core/logging.py` |
| B3 (модели, миграции, CRUD) | `backend/app/models/character.py`, `backend/app/models/snapshot.py`, `backend/app/models/idempotency.py`, `backend/app/models/applied_op.py`, `backend/alembic/**`, `backend/app/api/characters.py`, `backend/app/services/characters.py` |
| B4 (Celery) | `backend/app/tasks/**`, секция `worker` в `docker-compose.yml` |

Общее: `backend/app/db/base.py` создаёт B1 (базовый класс и сессия); B2 и B3 только импортируют.
