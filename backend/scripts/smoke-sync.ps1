param([string]$BaseUrl = "http://127.0.0.1:8000")

$ErrorActionPreference = "Stop"
$api = "$BaseUrl/api/v1"

function Invoke-Api {
  param([string]$Method, [string]$Path, $Body = $null, [hashtable]$Headers = @{})
  $params = @{ Method = $Method; Uri = "$api$Path"; Headers = $Headers; UseBasicParsing = $true }
  if ($null -ne $Body) {
    $params.Body = [System.Text.Encoding]::UTF8.GetBytes(($Body | ConvertTo-Json -Depth 20 -Compress))
    $params.ContentType = "application/json; charset=utf-8"
  }
  $status = 0
  $text = ""
  $responseHeaders = @{}
  try {
    $response = Invoke-WebRequest @params
    $status = [int]$response.StatusCode
    $text = $response.Content
    $responseHeaders = $response.Headers
  } catch {
    $failed = $_.Exception.Response
    if ($null -eq $failed) { throw }
    $status = [int]$failed.StatusCode
    if ($failed -is [System.Net.HttpWebResponse]) {
      $reader = New-Object System.IO.StreamReader($failed.GetResponseStream())
      $text = $reader.ReadToEnd()
      $responseHeaders = $failed.Headers
    } else {
      $text = $failed.Content.ReadAsStringAsync().Result
      $responseHeaders = $failed.Headers
    }
  }
  $json = $null
  if ($text) { $json = $text | ConvertFrom-Json }
  [pscustomobject]@{ Status = $status; Body = $json; Headers = $responseHeaders }
}

function Assert-That {
  param($Condition, [string]$Message)
  if (-not $Condition) { throw "SMOKE FAILED: $Message" }
  Write-Host "ok: $Message"
}

function New-Change {
  param([string]$CharacterId, [int]$BaseVersion, [array]$Patch, [string]$OpId = ([guid]::NewGuid().ToString()))
  @{ op_id = $OpId; character_id = $CharacterId; base_version = $BaseVersion; patch = $Patch }
}

function Invoke-Push {
  param($Headers, $Change, [string]$Key = ([guid]::NewGuid().ToString()))
  $all = @{} + $Headers
  $all["Idempotency-Key"] = $Key
  $body = @{ device_id = $script:DeviceId; changes = @($Change) }
  Invoke-Api -Method POST -Path "/sync/push" -Body $body -Headers $all
}

$script:DeviceId = [guid]::NewGuid().ToString()
$ready = Invoke-RestMethod -Uri "$BaseUrl/health/ready"
Assert-That ($ready.status -eq "ready") "health/ready reports ready"

$name = "smoke" + (Get-Random -Maximum 99999)
$password = "correct-horse-battery"
$register = Invoke-Api -Method POST -Path "/auth/register" -Body @{ username = $name; password = $password }
Assert-That ($register.Status -eq 201) "register returns 201"
$login = Invoke-Api -Method POST -Path "/auth/login" -Body @{ username = $name; password = $password } -Headers @{ "X-Client" = "mobile" }
Assert-That ($login.Status -eq 200 -and $login.Body.refresh_token) "mobile login returns a refresh token"
$auth = @{ Authorization = "Bearer $($login.Body.access_token)" }

$sheet = @{ profile = @{ id = "smoke"; level = 3 }; combat = @{ hp = @{ current = 20; max = 20 } }; notes = @{ text = "start" } }
$created = Invoke-Api -Method POST -Path "/characters" -Body @{ name = "Smoke"; client_key = $name; data = $sheet } -Headers $auth
Assert-That ($created.Status -eq 201 -and $created.Body.version -eq 1) "character created at version 1"
$id = $created.Body.id

$hp7 = @(@{ op = "replace"; path = "/combat/hp/current"; value = 7 })
$key = [guid]::NewGuid().ToString()
$change = New-Change -CharacterId $id -BaseVersion 1 -Patch $hp7
$first = Invoke-Push -Headers $auth -Change $change -Key $key
Assert-That ($first.Status -eq 200 -and $first.Body.results[0].status -eq "applied" -and $first.Body.results[0].version -eq 2) "push applies the change"

$replay = Invoke-Push -Headers $auth -Change $change -Key $key
Assert-That ($replay.Status -eq 200 -and ("$($replay.Headers['Idempotency-Replayed'])" -eq "true")) "the same key and body replay the stored answer"
Assert-That ($replay.Body.results[0].version -eq 2) "the replay does not apply the change twice"

$conflict = Invoke-Push -Headers $auth -Change (New-Change -CharacterId $id -BaseVersion 1 -Patch @(@{ op = "replace"; path = "/combat/hp/current"; value = 5 }))
Assert-That ($conflict.Body.results[0].status -eq "conflict" -and $conflict.Body.results[0].version -eq 2) "a critical field edited on both sides is a conflict"

$merged = Invoke-Push -Headers $auth -Change (New-Change -CharacterId $id -BaseVersion 1 -Patch @(@{ op = "replace"; path = "/notes/text"; value = "merged" }))
Assert-That ($merged.Body.results[0].status -eq "applied" -and $merged.Body.results[0].rebased -eq $true -and $merged.Body.results[0].version -eq 3) "independent fields are merged"

$noKey = Invoke-Api -Method POST -Path "/sync/push" -Body @{ device_id = [guid]::NewGuid().ToString(); changes = @($change) } -Headers $auth
Assert-That ($noKey.Status -eq 400) "push without Idempotency-Key is rejected"

$pull = Invoke-Api -Method GET -Path "/sync/pull?cursor=0&limit=200" -Headers $auth
$item = @($pull.Body.items | Where-Object { $_.id -eq $id })[0]
Assert-That ($pull.Status -eq 200 -and $item.version -eq 3 -and $item.data.notes.text -eq "merged") "pull returns the merged character"

$deleted = Invoke-Api -Method DELETE -Path "/characters/$id" -Headers $auth
Assert-That ($deleted.Status -eq 204) "character deleted"
$tombstones = Invoke-Api -Method GET -Path "/sync/pull?cursor=0&limit=200" -Headers $auth
$tomb = @($tombstones.Body.items | Where-Object { $_.id -eq $id })[0]
Assert-That ($tomb.deleted -eq $true) "pull returns a tombstone"

$refreshToken = $login.Body.refresh_token
$logout = Invoke-Api -Method POST -Path "/auth/logout" -Body @{ refresh_token = $refreshToken; client = "mobile" } -Headers (@{ "X-Client" = "mobile" } + $auth)
Assert-That ($logout.Status -eq 204) "mobile logout with the refresh token returns 204"
$after = Invoke-Api -Method POST -Path "/auth/refresh" -Body @{ refresh_token = $refreshToken; client = "mobile" } -Headers @{ "X-Client" = "mobile" }
Assert-That ($after.Status -eq 401) "the revoked refresh token no longer works"

Write-Host "SMOKE OK"
