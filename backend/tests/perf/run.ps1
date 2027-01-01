param(
    [string]$BaseUrl = "http://host.docker.internal:8080",
    [string]$Duration = "60s",
    [int]$SheetKb = 20
)

$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$results = Join-Path $here "results"
New-Item -ItemType Directory -Force -Path $results | Out-Null

docker run --rm -i -v "${here}:/perf" -e "BASE_URL=$BaseUrl" -e "DURATION=$Duration" -e "SHEET_KB=$SheetKb" grafana/k6 run --summary-export=/perf/results/summary.json /perf/load.js
$code = $LASTEXITCODE

docker compose exec -T api python -c "import urllib.request; print(urllib.request.urlopen('http://127.0.0.1:8000/metrics').read().decode())" | Set-Content -Encoding utf8 (Join-Path $results "metrics.txt")

exit $code
