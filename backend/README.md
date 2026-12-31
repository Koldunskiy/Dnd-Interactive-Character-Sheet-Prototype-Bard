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
