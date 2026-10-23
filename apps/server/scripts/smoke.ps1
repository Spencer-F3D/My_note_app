#requires -Version 5.1
<#
    smoke.ps1 - one-command smoke test for every endpoint.

    Usage:
      powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\smoke.ps1
      powershell ... -File .\scripts\smoke.ps1 -BaseUrl http://127.0.0.1:8787
      powershell ... -File .\scripts\smoke.ps1 -IncludeRateLimit   # NOTE: blocks login for 60s

    ASCII-only on purpose: Windows PowerShell 5.1 reads BOM-less UTF-8 as ANSI.
#>
[CmdletBinding()]
param(
    [string]$BaseUrl = 'http://127.0.0.1:8787',
    [string]$Username,
    [string]$Password,
    [switch]$IncludeRateLimit
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Net.Http

$serverRoot = Split-Path -Parent $PSScriptRoot
$devVars = Join-Path $serverRoot '.dev.vars'
$vars = @{}
if (Test-Path $devVars) {
    foreach ($line in Get-Content $devVars) {
        $t = $line.Trim()
        if (-not $t -or $t.StartsWith('#')) { continue }
        $i = $t.IndexOf('=')
        if ($i -gt 0) { $vars[$t.Substring(0, $i).Trim()] = $t.Substring($i + 1).Trim() }
    }
}
if (-not $Username) { $Username = $vars['SEED_USERNAME'] }
if (-not $Password) { $Password = $vars['SEED_PASSWORD'] }
if (-not $Username -or -not $Password) {
    Write-Host 'Missing credentials (pass -Username/-Password or set apps/server/.dev.vars)' -ForegroundColor Red
    exit 2
}

$client = New-Object System.Net.Http.HttpClient
$client.Timeout = [TimeSpan]::FromSeconds(20)
$script:passed = 0
$script:failed = 0
$script:rows = @()

function Invoke-Api {
    param(
        [string]$Method,
        [string]$Path,
        $Body = $null,
        [string]$Token = $null
    )
    $req = New-Object System.Net.Http.HttpRequestMessage((New-Object System.Net.Http.HttpMethod($Method)), "$BaseUrl$Path")
    if ($Token) {
        $req.Headers.Authorization = New-Object System.Net.Http.Headers.AuthenticationHeaderValue('Bearer', $Token)
    }
    if ($null -ne $Body) {
        $json = $Body | ConvertTo-Json -Compress -Depth 10
        $req.Content = New-Object System.Net.Http.StringContent($json, [System.Text.Encoding]::UTF8, 'application/json')
    }
    $resp = $client.SendAsync($req).GetAwaiter().GetResult()
    $text = $resp.Content.ReadAsStringAsync().GetAwaiter().GetResult()
    $obj = $null
    if ($text) { try { $obj = $text | ConvertFrom-Json } catch { $obj = $null } }
    return @{ Status = [int]$resp.StatusCode; Body = $obj; Raw = $text }
}

function Test-Case {
    param(
        [string]$Name,
        [int]$Expected,
        $Actual
    )
    $ok = ($Actual.Status -eq $Expected)
    if ($ok) { $script:passed++ } else { $script:failed++ }
    $script:rows += [pscustomobject]@{
        Result = $(if ($ok) { 'PASS' } else { 'FAIL' })
        Case   = $Name
        Expect = $Expected
        Actual = $Actual.Status
    }
}

Write-Host "Smoke test against $BaseUrl" -ForegroundColor Cyan

# --- health ---
Test-Case 'GET /health' 200 (Invoke-Api 'GET' '/health')

# --- auth ---
Test-Case 'POST /auth/login (wrong password) -> 401' 401 (Invoke-Api 'POST' '/auth/login' @{ username = $Username; password = 'definitely-wrong' })
Test-Case 'POST /auth/login (missing field) -> 400' 400 (Invoke-Api 'POST' '/auth/login' @{ username = $Username })

$login = Invoke-Api 'POST' '/auth/login' @{ username = $Username; password = $Password }
Test-Case 'POST /auth/login -> 200' 200 $login
$token = $login.Body.token
if (-not $token) {
    Write-Host 'Login failed, aborting.' -ForegroundColor Red
    $script:rows | Format-Table -AutoSize
    exit 1
}

# --- notes ---
Test-Case 'GET /notes (no token) -> 401' 401 (Invoke-Api 'GET' '/notes')
Test-Case 'GET /notes -> 200' 200 (Invoke-Api 'GET' '/notes' $null $token)

$created = Invoke-Api 'POST' '/notes' @{ title = 'smoke test note'; content = 'hello smoke' } $token
Test-Case 'POST /notes -> 201' 201 $created
$noteId = $created.Body.id

Test-Case 'GET /notes/:id -> 200' 200 (Invoke-Api 'GET' "/notes/$noteId" $null $token)
Test-Case 'PATCH /notes/:id -> 200' 200 (Invoke-Api 'PATCH' "/notes/$noteId" @{ content = 'updated'; version = 1 } $token)
Test-Case 'PATCH /notes/:id (stale version) -> 409' 409 (Invoke-Api 'PATCH' "/notes/$noteId" @{ content = 'conflict'; version = 1 } $token)
Test-Case 'GET /notes?q= -> 200' 200 (Invoke-Api 'GET' '/notes?q=smoke' $null $token)
Test-Case 'GET /notes?limit=1 -> 200' 200 (Invoke-Api 'GET' '/notes?limit=1' $null $token)

# --- exams ---
$exam = Invoke-Api 'POST' '/exams' @{ title = 'smoke exam'; dueAt = '2030-06-01T09:00:00+08:00'; kind = 'exam'; note = '' } $token
Test-Case 'POST /exams -> 201' 201 $exam
$examId = $exam.Body.id
Test-Case 'POST /exams (invalid date) -> 400' 400 (Invoke-Api 'POST' '/exams' @{ title = 'bad'; dueAt = 'nope' } $token)
Test-Case 'GET /exams?from=&to= -> 200' 200 (Invoke-Api 'GET' '/exams?from=2030-06-01T00:00:00Z&to=2030-06-02T00:00:00Z' $null $token)
Test-Case 'PATCH /exams/:id -> 200' 200 (Invoke-Api 'PATCH' "/exams/$examId" @{ title = 'smoke exam v2'; version = 1 } $token)
Test-Case 'DELETE /exams/:id -> 200' 200 (Invoke-Api 'DELETE' "/exams/$examId" $null $token)
Test-Case 'GET /exams/:id (deleted) -> 404' 404 (Invoke-Api 'GET' "/exams/$examId" $null $token)

# --- backup ---
Test-Case 'GET /backup/export (no token) -> 401' 401 (Invoke-Api 'GET' '/backup/export')
Test-Case 'GET /backup/export -> 200' 200 (Invoke-Api 'GET' '/backup/export' $null $token)
Test-Case 'POST /backup/run -> 200' 200 (Invoke-Api 'POST' '/backup/run' @{} $token)
Test-Case 'GET /backup/status -> 200' 200 (Invoke-Api 'GET' '/backup/status' $null $token)

# --- cleanup + logout ---
Test-Case 'DELETE /notes/:id -> 200' 200 (Invoke-Api 'DELETE' "/notes/$noteId" $null $token)
Test-Case 'GET /notes/:id (deleted) -> 404' 404 (Invoke-Api 'GET' "/notes/$noteId" $null $token)
Test-Case 'POST /auth/logout -> 200' 200 (Invoke-Api 'POST' '/auth/logout' @{} $token)
Test-Case 'GET /notes (after logout) -> 401' 401 (Invoke-Api 'GET' '/notes' $null $token)

# --- optional: rate limit (blocks login for 60 seconds) ---
if ($IncludeRateLimit) {
    $last = 0
    for ($i = 0; $i -lt 6; $i++) {
        $r = Invoke-Api 'POST' '/auth/login' @{ username = $Username; password = "wrong-$i" }
        $last = $r.Status
    }
    Test-Case 'POST /auth/login x6 (rate limited) -> 429' 429 @{ Status = $last }
}

$script:rows | Format-Table -AutoSize
$total = $script:passed + $script:failed
Write-Host "$($script:passed)/$total passed" -ForegroundColor $(if ($script:failed -eq 0) { 'Green' } else { 'Red' })
if ($script:failed -gt 0) { exit 1 } else { exit 0 }
