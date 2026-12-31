import re
from pathlib import Path

from app.core.config import Settings

BACKEND_DIR = Path(__file__).resolve().parents[2]
REPO_ROOT = BACKEND_DIR.parent
COMPOSE = REPO_ROOT / "docker-compose.prod.yml"
ENV_EXAMPLE = REPO_ROOT / ".env.example"
CADDYFILE = REPO_ROOT / "deploy" / "Caddyfile"
WORKFLOW = REPO_ROOT / ".github" / "workflows" / "backend.yml"
REQUIRED = ("POSTGRES_PASSWORD", "AURELIA_JWT_SECRET", "AURELIA_CORS_ORIGINS")
PROXY_ADDRESS = "172.30.250.10"
ADR_004 = REPO_ROOT / "docs" / "adr" / "ADR-004-background-jobs.md"


def _read(path: Path) -> str:
    assert path.is_file(), f"{path.name} is missing"
    return path.read_text(encoding="utf-8")


def _services(text: str) -> dict[str, str]:
    section = re.search(r"^services:\n(.*?)(?=^\w)", text, flags=re.MULTILINE | re.DOTALL)
    assert section is not None, "the services section is missing"
    blocks = re.findall(
        r"^  (\w+):\n(.*?)(?=^  \w|\Z)", section.group(1), flags=re.MULTILINE | re.DOTALL
    )
    return dict(blocks)


def test_the_required_secrets_have_no_default() -> None:
    text = _read(COMPOSE)
    for name in REQUIRED:
        assert "${" + name + ":?" in text
        assert "${" + name + ":-" not in text


def test_the_configuration_has_no_development_credentials() -> None:
    text = _read(COMPOSE)
    for forbidden in (
        "aurelia:aurelia@",
        "POSTGRES_PASSWORD: aurelia",
        "dev-only-change-me",
        "change-me-in-real-environments",
    ):
        assert forbidden not in text


def test_only_the_proxy_publishes_ports() -> None:
    services = _services(_read(COMPOSE))
    assert {"proxy", "api", "migrate", "worker", "beat", "postgres", "redis"} == set(services)
    published = {name for name, block in services.items() if "    ports:" in block}
    assert published == {"proxy"}


def test_the_application_runs_in_prod_mode_with_the_redis_rate_limiter() -> None:
    text = _read(COMPOSE)
    assert "AURELIA_ENVIRONMENT: prod" in text
    assert "memory" not in text


def test_prefixed_settings_are_known_to_the_application() -> None:
    text = _read(COMPOSE)
    keys = set(re.findall(r"^\s+(AURELIA_[A-Z_]+):", text, flags=re.MULTILINE))
    known = {f"AURELIA_{name.upper()}" for name in Settings.model_fields}
    assert {
        "AURELIA_ENVIRONMENT",
        "AURELIA_DATABASE_URL",
        "AURELIA_REDIS_URL",
        "AURELIA_JWT_SECRET",
        "AURELIA_CORS_ORIGINS",
    } <= keys
    assert keys <= known


def test_env_example_documents_exactly_the_compose_variables() -> None:
    compose = _read(COMPOSE)
    example = _read(ENV_EXAMPLE)
    used = set(re.findall(r"\$\{([A-Z][A-Z_]*)[:}]", compose))
    documented = set(re.findall(r"^([A-Z][A-Z_]*)=", example, flags=re.MULTILINE))
    assert used == documented
    for name in REQUIRED:
        assert re.search(rf"^{name}=$", example, flags=re.MULTILINE)


def test_migrations_run_in_a_separate_one_shot_service() -> None:
    services = _services(_read(COMPOSE))
    migrate = services["migrate"]
    assert 'command: ["alembic", "upgrade", "head"]' in migrate
    assert 'restart: "no"' in migrate
    done = "migrate:\n        condition: service_completed_successfully"
    assert done in services["api"]
    assert done in services["worker"]
    assert "alembic" not in services["api"]


def test_the_networks_isolate_the_data_services_from_the_outside() -> None:
    text = _read(COMPOSE)
    services = _services(text)
    assert re.search(r"^  backend:\n    internal: true", text, flags=re.MULTILINE)
    assert re.search(r"^  edge:\n    internal: true", text, flags=re.MULTILINE)
    for name in ("api", "migrate", "worker", "postgres", "redis"):
        assert "public" not in services[name]
    assert "public:" in services["proxy"]
    assert f"ipv4_address: {PROXY_ADDRESS}" in services["proxy"]
    assert f"FORWARDED_ALLOW_IPS: {PROXY_ADDRESS}" in services["api"]
    assert "backend" not in services["proxy"]


def test_the_state_lives_in_named_volumes() -> None:
    text = _read(COMPOSE)
    services = _services(text)
    assert "postgres_data:/var/lib/postgresql/data" in services["postgres"]
    assert "redis_data:/data" in services["redis"]
    assert '"--appendonly", "yes"' in services["redis"]
    volumes = text[text.index("\nvolumes:\n") :]
    for name in ("postgres_data", "redis_data", "caddy_data", "caddy_config"):
        assert f"  {name}:" in volumes


def test_the_worker_has_no_embedded_beat_and_no_image_healthcheck() -> None:
    services = _services(_read(COMPOSE))
    worker = services["worker"]
    assert '"-B"' not in worker
    assert '"-s"' not in worker
    assert "--concurrency=1" in worker
    assert "healthcheck:\n      disable: true" in worker
    assert "healthcheck:\n      disable: true" in services["migrate"]


def test_the_proxy_forwards_to_the_api() -> None:
    text = _read(CADDYFILE)
    assert "reverse_proxy api:8000" in text
    assert "auto_https off" in text


def test_the_workflow_checks_the_production_compose() -> None:
    text = _read(WORKFLOW)
    assert "name: backend / compose" in text
    job = text[text.index("name: backend / compose") :]
    assert "docker-compose.prod.yml" in job
    assert "docker compose config" in job
    assert "jq -e" in job
    assert "docker compose up -d --build" in job
    assert "/health/ready" in job


def test_exactly_one_service_runs_beat() -> None:
    services = _services(_read(COMPOSE))
    assert {name for name, block in services.items() if '"beat"' in block} == {"beat"}
    assert not {name for name, block in services.items() if '"-B"' in block}


def test_the_beat_service_is_a_single_internal_instance() -> None:
    beat = _services(_read(COMPOSE))["beat"]
    command = (
        'command: ["celery", "-A", "app.tasks.celery_app:celery_app", "beat", '
        '"-s", "/tmp/celerybeat-schedule", "--loglevel=INFO"]'
    )
    assert command in beat
    assert "deploy:\n      replicas: 1" in beat
    assert "healthcheck:\n      disable: true" in beat
    assert "ports:" not in beat
    assert "public" not in beat
    assert "migrate:\n        condition: service_completed_successfully" in beat


def test_the_adr_records_the_separate_scheduler() -> None:
    text = _read(ADR_004)
    assert "## Уточнение (B-09)" in text
    section = text[text.index("## Уточнение (B-09)") :]
    assert "docker-compose.prod.yml" in section
    assert "ровно один" in section
    assert "Несколько реплик воркера запускать нельзя" not in text


def test_the_workflow_checks_that_one_service_runs_beat() -> None:
    text = _read(WORKFLOW)
    job = text[text.index("name: backend / compose") :]
    assert 'any(.[]; . == "beat")' in job
    assert 'any(.[]; . == "-B")' in job
    assert "ps --status running --services" in job
