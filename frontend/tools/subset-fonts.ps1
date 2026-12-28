$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $PSScriptRoot
$fontDir = Join-Path $projectRoot 'assets\fonts'
$venv = Join-Path $env:TEMP 'perf-a-fonttools'
$python = Join-Path $venv 'Scripts\python.exe'
$tool = Join-Path $venv 'Scripts\pyftsubset.exe'

if (-not (Test-Path $tool)) {
  python -m venv $venv
  & $python -m pip install --quiet fonttools brotli
}

$faces = @(
  'CormorantGaramond-500', 'CormorantGaramond-600', 'CormorantGaramond-700',
  'Inter-400', 'Inter-500', 'Inter-600', 'Inter-700'
)

$unicodes = @(
  'U+0020-007E', 'U+00A0-017F', 'U+0400-04FF',
  'U+2010-2027', 'U+2030-203A', 'U+2044', 'U+20AC', 'U+2116', 'U+2122',
  'U+2190-2199', 'U+2212', 'U+2215', 'U+221E', 'U+2248', 'U+2260-2265',
  'U+25B2', 'U+25B6', 'U+25BC', 'U+2605', 'U+2606', 'U+2713', 'U+2764'
) -join ','

foreach ($face in $faces) {
  $source = Join-Path $fontDir "$face.ttf"
  $target = Join-Path $fontDir "$face.woff2"
  if (-not (Test-Path $source)) { throw "Missing source font: $source" }
  & $tool $source "--unicodes=$unicodes" '--flavor=woff2' '--layout-features=*' '--no-hinting' "--output-file=$target"
  if ($LASTEXITCODE -ne 0) { throw "pyftsubset failed for $face" }
}

& $python (Join-Path $PSScriptRoot 'check_font_coverage.py')
if ($LASTEXITCODE -ne 0) { throw 'Font coverage check failed' }
