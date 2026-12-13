# Diesel Global Trading 2027 - one-click start (Windows).
# Started by the "DGT 2027" desktop button (see install-desktop-shortcut.ps1) or by "Start DGT.cmd".
# 1. Checks Node.js and npm, installs packages when they are missing or out of date, creates .env if missing.
# 2. Starts the app (npm start) in its own window, unless it is already running.
# 3. Starts JARVIS (npm run jarvis) in a second window, unless it is already running. JARVIS keeps the mail mode in .env.
# 4. Opens http://localhost:<PORT> in the default browser.
# To stop: close the two windows "DGT app" and "DGT JARVIS" (or press Ctrl+C in them).
# Nothing here changes .env once it exists, sends a message, or touches the database.

$ErrorActionPreference = 'Stop'
$AppDir = Split-Path -Parent $PSScriptRoot
Set-Location $AppDir
$Host.UI.RawUI.WindowTitle = 'DGT 2027 - starting'

function Say($text) { Write-Host $text }
function Fail($text) {
  Write-Host ''
  Write-Host $text -ForegroundColor Red
  Write-Host ''
  Read-Host 'Press Enter to close this window'
  exit 1
}

# Reads one setting from .env (KEY=value). Returns $default when it is not set.
function Get-EnvSetting($name, $default) {
  $file = Join-Path $AppDir '.env'
  if (Test-Path $file) {
    foreach ($line in Get-Content $file) {
      if ($line -match "^\s*$name\s*=\s*(.*?)\s*$") {
        $value = $Matches[1].Trim('"').Trim("'")
        if ($value -ne '') { return $value }
      }
    }
  }
  return $default
}

# True when something answers on 127.0.0.1:<port> within 500 ms.
function Test-Port([int]$port) {
  $client = New-Object System.Net.Sockets.TcpClient
  try {
    $task = $client.ConnectAsync('127.0.0.1', $port)
    return ($task.Wait(500) -and $client.Connected)
  } catch { return $false } finally { $client.Close() }
}

function Wait-Port([int]$port, [int]$seconds, $what) {
  $deadline = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $deadline) {
    if (Test-Port $port) { return $true }
    Write-Host -NoNewline '.'
    Start-Sleep -Seconds 1
  }
  Write-Host ''
  return $false
}

# Opens a new PowerShell window with a title that runs one npm command in the app folder and stays open.
function Start-Window($title, $npmArgs) {
  $command = "`$Host.UI.RawUI.WindowTitle = '$title'; Set-Location -LiteralPath '$($AppDir -replace "'", "''")'; npm $npmArgs"
  Start-Process powershell.exe -ArgumentList @('-NoExit', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', $command) | Out-Null
}

Say '=== Diesel Global Trading 2027 ==='
Say "App folder: $AppDir"

# --- Node.js and npm ---
if (-not (Get-Command node -ErrorAction SilentlyContinue) -or -not (Get-Command npm -ErrorAction SilentlyContinue)) {
  Start-Process 'https://nodejs.org/en/download'
  Fail "Node.js is not installed (or not on the PATH). Install the LTS version from nodejs.org (the page is opening now), restart the PC, then double-click the DGT 2027 button again."
}
$nodeVersion = (& node -v).Trim()
$parts = $nodeVersion.TrimStart('v').Split('.')
if ([int]$parts[0] -lt 22 -or ([int]$parts[0] -eq 22 -and [int]$parts[1] -lt 9)) {
  Start-Process 'https://nodejs.org/en/download'
  Fail "Node.js $nodeVersion is too old: the app needs 22.9 or newer. Install the LTS version from nodejs.org, then try again."
}
Say "Node.js $nodeVersion found."

# --- .env ---
if (-not (Test-Path (Join-Path $AppDir '.env'))) {
  Copy-Item (Join-Path $AppDir '.env.example') (Join-Path $AppDir '.env')
  Say 'Created .env from .env.example (first start).'
}

$port = [int](Get-EnvSetting 'PORT' '3000')
$jarvisPort = [int](Get-EnvSetting 'JARVIS_PORT' '3100')
$url = "http://localhost:$port"
$appRunning = Test-Port $port
$jarvisRunning = Test-Port $jarvisPort

# --- Packages (only when the app is not running, so files in use are not replaced) ---
if (-not $appRunning -and -not $jarvisRunning) {
  $lock = Join-Path $AppDir 'package-lock.json'
  $installed = Join-Path $AppDir 'node_modules\.package-lock.json'
  $needInstall = -not (Test-Path $installed)
  if (-not $needInstall -and (Test-Path $lock)) {
    $needInstall = (Get-Item $lock).LastWriteTime -gt (Get-Item $installed).LastWriteTime
  }
  if ($needInstall) {
    Say 'Installing packages (npm install). The first time this takes a few minutes...'
    & npm install
    if ($LASTEXITCODE -ne 0) { Fail 'npm install failed. Check the internet connection and try again; the messages above say what went wrong.' }
  }
}

# --- The app ---
if ($appRunning) {
  Say "The app is already running on port $port."
} else {
  Say "Starting the app in a new window 'DGT app'..."
  Start-Window 'DGT app' 'start'
  Write-Host -NoNewline 'Waiting for the app'
  if (-not (Wait-Port $port 120 'app')) {
    Fail "The app did not start within 2 minutes. Look at the 'DGT app' window for the error message. If port $port is used by another program, set PORT=3005 in app\.env."
  }
  Say ' ready.'
}

# --- JARVIS (needs the app first: the app writes the service token JARVIS reads) ---
if ($jarvisRunning) {
  Say "JARVIS is already running on port $jarvisPort."
} else {
  Say "Starting JARVIS in a new window 'DGT JARVIS' (mail mode: $(Get-EnvSetting 'JARVIS_MAIL_MODE' 'simulated'))..."
  Start-Window 'DGT JARVIS' 'run jarvis'
}

# --- Browser ---
Say "Opening $url"
Start-Process $url
Say ''
Say "Done. To stop: close the windows 'DGT app' and 'DGT JARVIS'."
Start-Sleep -Seconds 4
