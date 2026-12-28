$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$projectRoot = Split-Path -Parent $PSScriptRoot

function New-SquareIcon {
  param([string]$Source, [string]$Target, [int]$Size)
  $image = [System.Drawing.Image]::FromFile($Source)
  try {
    $bitmap = New-Object System.Drawing.Bitmap($Size, $Size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
    try {
      $graphics.Clear([System.Drawing.Color]::Transparent)
      $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
      $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
      $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
      $scale = [Math]::Min($Size / $image.Width, $Size / $image.Height)
      $width = [int][Math]::Round($image.Width * $scale)
      $height = [int][Math]::Round($image.Height * $scale)
      $left = [int][Math]::Floor(($Size - $width) / 2)
      $top = [int][Math]::Floor(($Size - $height) / 2)
      $graphics.DrawImage($image, $left, $top, $width, $height)
      $bitmap.Save($Target, [System.Drawing.Imaging.ImageFormat]::Png)
    } finally {
      $graphics.Dispose()
      $bitmap.Dispose()
    }
  } finally {
    $image.Dispose()
  }
}

$favicon = Join-Path $projectRoot 'bardfav.png'
New-SquareIcon -Source $favicon -Target (Join-Path $projectRoot 'bardfav-32.png') -Size 32
New-SquareIcon -Source $favicon -Target (Join-Path $projectRoot 'bardfav-192.png') -Size 192

$portrait = Join-Path $projectRoot 'assets\portrait.png'
$webp = Join-Path $projectRoot 'assets\portrait.webp'
$cwebp = (Get-Command cwebp -ErrorAction Stop).Source
$probe = [System.Drawing.Image]::FromFile($portrait)
try { $width = $probe.Width; $height = $probe.Height } finally { $probe.Dispose() }
Write-Output "portrait.png: ${width}x${height}"

$resize = @()
if ($width -gt 1600) { $resize = @('-resize', '1600', '0') }

foreach ($quality in @(82, 74)) {
  & $cwebp @resize '-q' $quality '-m' '6' '-alpha_q' '90' $portrait '-o' $webp
  if ($LASTEXITCODE -ne 0) { throw 'cwebp failed' }
  $size = (Get-Item $webp).Length
  Write-Output "portrait.webp q=$quality size=$size"
  if ($size -le 500000) { break }
}
if ((Get-Item $webp).Length -gt 500000) { throw 'portrait.webp is still larger than 500000 bytes' }
