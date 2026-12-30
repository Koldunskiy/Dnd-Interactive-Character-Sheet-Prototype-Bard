# Процесс разработки и проверок

Все проверки сначала выполняются локально, на GitHub уходит только готовый и проверенный результат. CI на GitHub остаётся второй страховкой и условием слияния.

## Порядок работы над задачей

```powershell
git switch main
git pull --ff-only origin main
git switch -c feat/<короткое-имя>
# ... работа (Copilot или вручную), коммиты ...
powershell -File scripts\verify.ps1 -Mode Full
git push -u origin feat/<короткое-имя>
# открыть Pull Request по ссылке из вывода git push, дождаться зелёного CI, нажать Merge
git switch main
git pull --ff-only origin main
git branch -d feat/<короткое-имя>
```

Шаблон Pull Request лежит в `.github/pull_request_template.md`. Размер PR по ТЗ не больше 300 строк (кроме каркасов, миграций и сгенерированных файлов).

## Локальный гейт `scripts/verify.ps1`

Скрипт запускает те же проверки, что CI, и только для изменённых путей (сравнение с `origin/main`).

| Режим | Что запускается | Когда |
| --- | --- | --- |
| `-Mode Fast` (по умолчанию) | backend: ruff, ruff format, mypy, pytest без PostgreSQL; frontend: eslint, prettier, node-тесты | Перед каждым push (хук pre-push) |
| `-Mode Full` | Fast плюс PostgreSQL-тесты с порогом покрытия веток 80% (см. ниже), Playwright e2e в контейнере CI, gitleaks, actionlint | Перед созданием PR и перед слиянием |

Полезные ключи: `-All` (проверить всё, а не только изменённое), `-E2eAll` (весь e2e-набор, а не только раскладку), `-Base <ветка>`, `-Python <путь>`. Режим Full требует запущенного Docker Desktop.

Порог покрытия веток для `app/services` и `app/api` равен 80% (цель по ТЗ E2-09). Он поднят с временных 65% после WAVE-4C1: в `backend/pyproject.toml` включена трассировка greenlet (`[tool.coverage.run] concurrency`), без неё код после `await` на сессии SQLAlchemy не попадал в замер; фактическое покрытие на момент поднятия около 92%. Значение хранится в двух местах, менять синхронно: `$CoverageMin` в `scripts/verify.ps1` и `--cov-fail-under` в `.github/workflows/backend.yml`. Согласованность значений и минимум 80% проверяет `backend/tests/unit/test_coverage_threshold.py`.

Предупреждения ESLint ограничены числом: скрипт `lint` во `frontend/package.json` запускает `eslint . --max-warnings=189`, поэтому новое предупреждение сверх этого числа ломает `npm run lint`, CI и `scripts/verify.ps1`. Число можно только уменьшать: после очистки предупреждений уменьшайте значение в `package.json` до фактического. Для нового кода в `scripts/api` и `scripts/sync` правила `no-undef`, `no-unused-vars` и `preserve-caught-error` включены как ошибки.

Первичная настройка (один раз):

```powershell
python -m venv backend\.venv
backend\.venv\Scripts\python -m pip install -e "backend[dev]"
Set-Location frontend
npm ci
Set-Location ..
powershell -File scripts\install-hooks.ps1
```

Хук можно пропустить один раз: `git push --no-verify` (CI всё равно проверит).

## Защита ветки `main` (настраивается на GitHub вручную)

Settings, Branches, Add branch ruleset или Add rule для `main`:

1. Require a pull request before merging (число одобрений 0, ревью владелец делает по чек-листу в PR).
2. Require status checks to pass before merging: `frontend / checks`, `frontend / e2e-smoke`, `backend / checks`, `gitleaks`.
3. Block force pushes. Restrict deletions.
4. По желанию: Do not allow bypassing the above settings (без неё администратор может сливать мимо правил).

Проверки появятся в списке выбора только после того, как они хотя бы раз отработали на открытом PR за последние 7 дней. Поэтому сначала откройте PR с этим изменением, дождитесь прогона и только потом включайте правило. Способ слияния: Create a merge commit (как в текущей истории).
