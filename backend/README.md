# Aurelia backend

FastAPI + SQLAlchemy 2 (async) + PostgreSQL + Redis + Celery. Контракты: `../docs/api.md`, `../docs/sync-protocol.md`, `../docs/db-model-spec.md`.

## Запуск проверок (PowerShell)

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -e ".[dev]"
ruff check .
ruff format --check .
mypy
pytest
```

## Инфраструктура

```powershell
docker compose up -d postgres redis
```

Настройки читаются из переменных окружения с префиксом `AURELIA_` (пример: `.env.example`). Тесты не требуют БД и Redis.

## Образ и запуск

```powershell
docker build -t aurelia-api backend
docker run --rm -p 127.0.0.1:8000:8000 aurelia-api
```

Образ собирается в два этапа, работает от пользователя `app` и содержит `HEALTHCHECK` на `/health`. Параметры сервера задаются переменными окружения: `UVICORN_WORKERS` (число процессов, по умолчанию 2), `UVICORN_HOST`, `UVICORN_PORT`, `FORWARDED_ALLOW_IPS` (адреса доверенных прокси, см. ADR-006). Миграции запускаются отдельной командой и при старте сервера не выполняются: `docker compose run --rm api alembic upgrade head`. Healthcheck образа отключён для контейнера Celery в `docker-compose.yml`.

## Production-конфигурация

`docker-compose.prod.yml` поднимает обратный прокси (Caddy), API, одноразовый сервис миграций, воркер Celery, отдельный планировщик beat, PostgreSQL и Redis. Наружу опубликован только порт прокси; сети `edge` и `backend` внутренние. Секреты задаются в окружении или в файле `.env` рядом с Compose-файлом (образец - `.env.example` в корне): `POSTGRES_PASSWORD` (только буквы и цифры), `AURELIA_JWT_SECRET`, `AURELIA_CORS_ORIGINS`. Если значение пустое, `docker compose` не соберёт конфигурацию.

```powershell
Copy-Item .env.example .env
docker compose -f docker-compose.prod.yml up -d --build
```

Пароль PostgreSQL применяется при первой инициализации тома. Подсеть `172.30.250.0/24` и адрес прокси `172.30.250.10` фиксированы: на них указывает `FORWARDED_ALLOW_IPS` (ADR-006). Прокси отдаёт HTTP без TLS (HTTPS - задача O-03). Расписание выполняет отдельный сервис `beat`: он должен работать в одном экземпляре, иначе периодические задачи запускались бы дважды.

## Метрики

`GET /metrics` отдаёт метрики в формате Prometheus: число запросов и ошибок по шаблону маршрута и коду ответа, задержки (гистограмма) и число конфликтов синхронизации. Эндпоинт доступен только внутри сети Compose: обратный прокси отвечает на него 404. В образе включён режим нескольких процессов (`PROMETHEUS_MULTIPROC_DIR=/tmp/prometheus`), а в Compose этот каталог смонтирован как `tmpfs`, поэтому значения сбрасываются при перезапуске контейнера. Операционные показатели считаются при каждом запросе `/metrics`: `aurelia_queue_depth` и `aurelia_queue_oldest_message_age_seconds` (очередь Celery `celery` в Redis; возраст берётся из заголовка `aurelia_published_at`, который добавляется при публикации задачи, у сообщений без заголовка он неизвестен и не выводится), `aurelia_dead_letter_jobs` (число строк в таблице `job_failures`). `aurelia_metrics_source_up{source="redis|database"}` показывает, ответил ли источник; при сбое его показатели не выводятся, а `/metrics` отвечает 200.
