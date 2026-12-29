param([Parameter(ValueFromRemainingArguments = $true)][string[]]$PlaywrightArgs)

$ErrorActionPreference = "Stop"
$repo = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$image = "mcr.microsoft.com/playwright:v1.66.1-noble"
$quoted = ($PlaywrightArgs | ForEach-Object { "'" + ($_ -replace "'", "'\''") + "'" }) -join " "
$inner = @(
  "set -e",
  "fc-list | grep -qi 'Liberation Sans' || (apt-get update -qq && apt-get install -y -qq --no-install-recommends fonts-liberation)",
  "cp /work/frontend/e2e/fonts.conf /etc/fonts/local.conf",
  "fc-cache -f",
  "cd /work/frontend",
  "npm ci --no-audit --no-fund",
  "E2E_CONTAINER=1 npx playwright test $quoted"
) -join " && "

docker run --rm --ipc=host `
  -e CI=1 `
  -e E2E_RECORD_BASELINE `
  -e E2E_RECORD_PANELS `
  -e E2E_BASE_SHA `
  -v "${repo}:/work" `
  -v /work/frontend/node_modules `
  -w /work `
  $image bash -lc $inner
exit $LASTEXITCODE
