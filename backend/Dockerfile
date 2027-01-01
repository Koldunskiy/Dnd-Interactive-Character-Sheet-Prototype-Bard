FROM python:3.12-slim AS builder

ENV PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /build

RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"

COPY pyproject.toml ./pyproject.toml
COPY app ./app
RUN pip install . \
    && pip uninstall -y aurelia-backend \
    && pip uninstall -y pip


FROM python:3.12-slim AS runtime

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PATH="/opt/venv/bin:$PATH" \
    UVICORN_HOST=0.0.0.0 \
    UVICORN_PORT=8000 \
    UVICORN_WORKERS=2 \
    PROMETHEUS_MULTIPROC_DIR=/tmp/prometheus

WORKDIR /app

RUN addgroup --system app && adduser --system --ingroup app app \
    && mkdir -p /tmp/prometheus && chown app:app /tmp/prometheus

COPY --from=builder /opt/venv /opt/venv
COPY pyproject.toml ./pyproject.toml
COPY app ./app
COPY alembic.ini ./
COPY alembic ./alembic

USER app

EXPOSE 8000

HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=3 \
    CMD ["python", "-c", "import os, sys, urllib.request; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:' + os.environ.get('UVICORN_PORT', '8000') + '/health', timeout=3).status == 200 else 1)"]

CMD ["uvicorn", "app.main:app"]
