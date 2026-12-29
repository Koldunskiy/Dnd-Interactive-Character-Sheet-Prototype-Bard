# Aurelia Interactive Character Sheet

Интерактивный лист персонажа с локальной сборкой для веба и Android.

## Структура

Приложение находится в каталоге `frontend/`: все пути в списке ниже даны относительно него. В корне репозитория остаются `.github/`, `AGENTS.md`, `README.md`, `wrangler.jsonc` и `.gitignore`.

- `index.html` - точка входа, `bardfav-32.png` и `bardfav-192.png` - значки сайта (`bardfav.png` - исходник).
- `scripts/` - рабочая логика и модули приложения (`scripts/rules/` - правила, `scripts/render/` - рендер, `scripts/workspace/` - рабочая область действий).
- `styles/` - CSS-слои интерфейса; порядок подключения задаёт `index.html` и описывает `docs/architecture.md`.
- `data/` - данные персонажей и заклинаний.
- `assets/` - шрифты и портреты.
- `tests/` - тесты (`node --test`), `tests/helpers/` - общие помощники, `tests/snapshots/` - эталонные разметки.
- `tools/` - подготовка сборки (`prepare-web.mjs`), генераторы данных и печатных листов (`tools/data-build/`).
- `docs/` - документация проекта, `docs/archive/` - завершённые рабочие пакеты.
- `design/` - действующий эталон оформления, `design/archive/` - старые эталоны.
- `android/` - проект Capacitor для Android, `integrations/` - Telegram-интеграция.
- `.assetsignore` и `wrangler.jsonc` - публикация на Cloudflare: что раздаётся, а что нет.
- `e2e/` - Playwright smoke-тесты шапки и навигации; запуск: `npm run test:e2e`.
- `backend/` - серверная часть (FastAPI, волна 1); `docker-compose.yml` - локальная инфраструктура (PostgreSQL, Redis, API); контракты и ADR - в корневом `docs/`.

## Запуск проверки

Используется универсальный gate репозитория через `validate-python`; приложение и сетевые сборочные команды для этой задачи не запускались.
