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
