# One-time setup: use the repository hooks from .githooks (pre-push runs scripts\verify.ps1 -Mode Fast).
$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $root
& git config core.hooksPath .githooks
if ($LASTEXITCODE -ne 0) { throw "git config core.hooksPath failed" }
Write-Host "Hooks installed: core.hooksPath = $(& git config core.hooksPath)"
Write-Host "Skip the gate once with: git push --no-verify"
