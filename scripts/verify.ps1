<#
.SYNOPSIS
  Local quality gate: runs the same checks as CI, limited to the paths that changed.

.DESCRIPTION
  Fast (default): backend ruff, ruff format, mypy, pytest without PostgreSQL;
                  frontend eslint, prettier check, node unit tests.
  Full:           Fast plus PostgreSQL and Redis integration tests with a coverage gate,
                  Playwright e2e in the CI container, gitleaks and actionlint (needs Docker).
  Changed paths come from "git diff <Base>...HEAD", the working tree and untracked files.
  The script stops at the first failed step and exits with code 1.

.EXAMPLE
  powershell -File scripts\verify.ps1
  powershell -File scripts\verify.ps1 -Mode Full
  powershell -File scripts\verify.ps1 -Mode Full -All -E2eAll
#>
param(
  [ValidateSet("Fast", "Full")][string]$Mode = "Fast",
  [string]$Base = "origin/main",
  [switch]$All,
  [switch]$E2eAll,
  [string]$Python = ""
)

$ErrorActionPreference = "Stop"
$Root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $Root

$CoverageMin = 80
$PgName = "aurelia-verify-pg"
$PgPort = 55432
$RedisName = "aurelia-verify-redis"
$RedisPort = 56379
$Results = New-Object System.Collections.ArrayList
$Started = Get-Date

function Write-Summary {
  Write-Host ""
  Write-Host "=== Summary ($Mode) ===" -ForegroundColor Cyan
  if ($Results.Count -gt 0) { $Results | Format-Table -AutoSize | Out-String | Write-Host }
  $total = [math]::Round(((Get-Date) - $Started).TotalSeconds, 1)
  Write-Host "Total: $total s"
}

function Exec {
  param([string]$File, [string[]]$Arguments = @())
  & $File @Arguments
  if ($LASTEXITCODE -ne 0) {
    throw "Command failed with exit code ${LASTEXITCODE}: $File $($Arguments -join ' ')"
  }
}

function Invoke-Quiet {
  param([scriptblock]$Body)
  $previous = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try { & $Body *> $null } finally { $ErrorActionPreference = $previous }
}

function Use-Directory {
  param([string]$Path, [scriptblock]$Body)
  Push-Location (Join-Path $Root $Path)
  try { & $Body } finally { Pop-Location }
}

function Invoke-Step {
  param([string]$Name, [scriptblock]$Body)
  Write-Host ""
  Write-Host "=== $Name ===" -ForegroundColor Cyan
  $timer = [Diagnostics.Stopwatch]::StartNew()
  $global:LASTEXITCODE = 0
  $ok = $true
  try { & $Body } catch { Write-Host $_.Exception.Message -ForegroundColor Red; $ok = $false }
  $timer.Stop()
  $label = "ok"
  if (-not $ok) { $label = "FAILED" }
  [void]$Results.Add([pscustomobject]@{ Step = $Name; Result = $label; Seconds = [math]::Round($timer.Elapsed.TotalSeconds, 1) })
  if (-not $ok) {
    Write-Summary
    Write-Host "VERIFY FAILED at: $Name" -ForegroundColor Red
    exit 1
  }
}

function Assert-Docker {
  Invoke-Quiet { & docker version --format "{{.Server.Version}}" }
  if ($LASTEXITCODE -ne 0) {
    throw "Docker is not running. Start Docker Desktop or use -Mode Fast."
  }
}

function Start-TestPostgres {
  Invoke-Quiet { & docker rm -f $PgName }
  Exec "docker" @(
    "run", "-d", "--rm", "--name", $PgName,
    "-e", "POSTGRES_USER=aurelia", "-e", "POSTGRES_PASSWORD=aurelia", "-e", "POSTGRES_DB=aurelia_test",
    "-p", "127.0.0.1:${PgPort}:5432", "postgres:16-alpine"
  )
  for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Seconds 1
    $log = (cmd /c "docker logs $PgName 2>&1" | Out-String)
    if ([regex]::Matches($log, "ready to accept connections").Count -ge 2) { return }
  }
  throw "PostgreSQL container did not become ready in 60 s"
}

function Stop-TestPostgres {
  Invoke-Quiet { & docker rm -f $PgName }
}

function Start-TestRedis {
  Invoke-Quiet { & docker rm -f $RedisName }
  Exec "docker" @(
    "run", "-d", "--rm", "--name", $RedisName,
    "-p", "127.0.0.1:${RedisPort}:6379", "redis:7-alpine"
  )
  for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Seconds 1
    $pong = (cmd /c "docker exec $RedisName redis-cli ping 2>&1" | Out-String)
    if ($pong -match "PONG") { return }
  }
  throw "Redis container did not become ready in 30 s"
}

function Stop-TestRedis {
  Invoke-Quiet { & docker rm -f $RedisName }
}

# Which paths changed
Invoke-Quiet { & git rev-parse --verify --quiet $Base }
$baseOk = ($LASTEXITCODE -eq 0)
if (-not $baseOk) { Write-Host "Base '$Base' not found: checking everything." -ForegroundColor Yellow }

$changed = @()
if ($baseOk -and -not $All) {
  $changed += @(& git diff --name-only "$Base...HEAD")
  $changed += @(& git diff --name-only HEAD)
  $changed += @(& git ls-files --others --exclude-standard)
  $changed = @($changed | Where-Object { $_ } | ForEach-Object { $_ -replace "\\", "/" } | Sort-Object -Unique)
}
$everything = ($All -or (-not $baseOk))

function Test-Touched {
  param([string]$Pattern)
  if ($everything) { return $true }
  foreach ($file in $changed) { if ($file -match $Pattern) { return $true } }
  return $false
}

$touchBackend = Test-Touched '^(backend/|docs/sync-test-vectors\.json$|docker-compose\.yml$)'
$touchFrontend = Test-Touched '^(frontend/|docs/sync-test-vectors\.json$|backend/app/services/sync_rules\.py$)'
$touchRender = Test-Touched '^frontend/(styles/|e2e/|scripts/|data/|assets/|index\.html$|package(-lock)?\.json$|playwright\.config\.mjs$)'
$touchWorkflow = Test-Touched '^\.github/workflows/'

$py = $Python
if (-not $py) {
  $venvPython = Join-Path $Root "backend\.venv\Scripts\python.exe"
  if (Test-Path $venvPython) { $py = $venvPython } else { $py = "python" }
}

Write-Host "verify: mode=$Mode base=$Base everything=$everything changed=$($changed.Count)" -ForegroundColor Cyan
$ran = $false

if ($Mode -eq "Full") {
  Invoke-Step "docker is available" { Assert-Docker }
}

if ($touchBackend) {
  $ran = $true
  Invoke-Step "backend: ruff check" { Use-Directory "backend" { Exec $py @("-m", "ruff", "check", ".") } }
  Invoke-Step "backend: ruff format --check" { Use-Directory "backend" { Exec $py @("-m", "ruff", "format", "--check", ".") } }
  Invoke-Step "backend: mypy" { Use-Directory "backend" { Exec $py @("-m", "mypy") } }
  if ($Mode -eq "Full") {
    Invoke-Step "backend: pytest + PostgreSQL + Redis + branch coverage >= $CoverageMin%" {
      Start-TestPostgres
      try {
        Start-TestRedis
        $env:AURELIA_TEST_PG_URL = "postgresql+asyncpg://aurelia:aurelia@127.0.0.1:${PgPort}/aurelia_test"
        $env:AURELIA_TEST_REDIS_URL = "redis://127.0.0.1:${RedisPort}/15"
        Use-Directory "backend" {
          Exec $py @(
            "-m", "pytest", "-q",
            "--cov=app/services", "--cov=app/api", "--cov-branch",
            "--cov-report=term-missing", "--cov-fail-under=$CoverageMin"
          )
        }
      } finally {
        Remove-Item Env:AURELIA_TEST_PG_URL -ErrorAction SilentlyContinue
        Remove-Item Env:AURELIA_TEST_REDIS_URL -ErrorAction SilentlyContinue
        Stop-TestRedis
        Stop-TestPostgres
      }
    }
  } else {
    Invoke-Step "backend: pytest (PostgreSQL integration tests are skipped)" {
      Remove-Item Env:AURELIA_TEST_PG_URL -ErrorAction SilentlyContinue
      Use-Directory "backend" { Exec $py @("-m", "pytest", "-q") }
    }
  }
}

if ($touchFrontend) {
  $ran = $true
  if (-not (Test-Path (Join-Path $Root "frontend\node_modules"))) {
    Invoke-Step "frontend: npm ci" { Use-Directory "frontend" { Exec "npm.cmd" @("ci") } }
  }
  Invoke-Step "frontend: eslint" { Use-Directory "frontend" { Exec "npm.cmd" @("run", "lint") } }
  Invoke-Step "frontend: prettier check" { Use-Directory "frontend" { Exec "npm.cmd" @("run", "format:check") } }
  Invoke-Step "frontend: node unit tests" { Use-Directory "frontend" { Exec "npm.cmd" @("test") } }
}

if ($Mode -eq "Full") {
  if ($E2eAll -or $touchRender) {
    $ran = $true
    $workers = [Math]::Max(2, [Math]::Min(4, [int]([Environment]::ProcessorCount / 4)))
    $e2eScript = Join-Path $Root "frontend\tools\e2e-docker.ps1"
    $specs = @(
      "e2e/environment.spec.mjs", "e2e/assets.spec.mjs", "e2e/local-store.spec.mjs",
      "e2e/header-title.spec.mjs", "e2e/render-scope.spec.mjs",
      "e2e/header.spec.mjs", "e2e/header-edvin-1100.spec.mjs", "e2e/header-labels.spec.mjs",
      "e2e/header-mobile.spec.mjs", "e2e/panel-equivalence.spec.mjs",
      "e2e/account.spec.mjs", "e2e/remote-apply.spec.mjs", "e2e/decisions.spec.mjs"
    )
    $e2eArgs = @("--fully-parallel", "--workers=$workers")
    if (-not $E2eAll) { $e2eArgs = $specs + $e2eArgs }
    Invoke-Step "frontend: e2e in the Playwright container (workers=$workers)" {
      Exec "powershell" (@("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", $e2eScript) + $e2eArgs)
    }
  }
  $ran = $true
  Invoke-Step "gitleaks (git history)" {
    Exec "docker" @(
      "run", "--rm", "-v", "${Root}:/repo", "zricethezav/gitleaks:latest",
      "detect", "--source", "/repo", "--config", "/repo/.gitleaks.toml", "--no-banner", "--redact"
    )
  }
  if ($touchWorkflow) {
    Invoke-Step "actionlint (workflows)" {
      Exec "docker" @("run", "--rm", "-v", "${Root}:/repo", "-w", "/repo", "rhysd/actionlint:latest", "-color")
    }
  }
}

if (-not $ran) { Write-Host "Nothing to check for the changed files." -ForegroundColor Yellow }
Write-Summary
Write-Host "VERIFY OK" -ForegroundColor Green
exit 0
