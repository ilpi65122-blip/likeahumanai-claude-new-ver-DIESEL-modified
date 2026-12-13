# Diesel Global Trading 2027 - one-click start (Windows).
# Started by the "DGT 2027" desktop button (see install-desktop-shortcut.ps1) or by "Start DGT.cmd".
# 1. Checks Node.js and npm, installs packages when they are missing or out of date, creates .env if missing.
# 2. Finds the port: PORT from .env, unless another program (for example another website) already uses it; then the first
#    free port of 3027, 3037, 3047... The choice is remembered in app\.jarvis\launcher-ports (local only, not in Git).
#    It looks at the page on the port, so it never mistakes another site for DGT.
# 3. Starts the app (npm start) in its own window, unless DGT is already running there.
# 4. Starts JARVIS (npm run jarvis) in a second window, unless it is already running, pointed at that port.
#    JARVIS keeps the mail mode in .env. Its own page moves the same way (3100, else 3127, 3137...).
# 5. Opens http://localhost:<port> in the default browser.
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

# What answers on a port: 'free', 'dgt' (this app), 'jarvis' (the JARVIS page) or 'other' (another program).
function Get-PortOwner([int]$port) {
  if (-not (Test-Port $port)) { return 'free' }
  try {
    $page = Invoke-WebRequest -Uri "http://127.0.0.1:$port/" -UseBasicParsing -TimeoutSec 5
    $html = [string]$page.Content
  } catch {
    $html = ''
    if ($_.Exception.Response) {
      try { $html = (New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())).ReadToEnd() } catch { }
    }
  }
  if ($html -match 'Diesel Global Trading 2027') { return 'dgt' }
  if ($html -match '<title>JARVIS') { return 'jarvis' }
  return 'other'
}

# First port of $candidates that already runs $want, or else the first free one.
function Select-Port($candidates, $want, $what) {
  $free = $null
  foreach ($p in ($candidates | Where-Object { $_ } | Select-Object -Unique)) {
    $owner = Get-PortOwner ([int]$p)
    if ($owner -eq $want) { return @{ Port = [int]$p; Running = $true } }
    if ($owner -eq 'free' -and -not $free) { $free = [int]$p }
    if ($owner -ne 'free' -and $owner -ne $want) { Say "Port $p is used by another program; $what will not use it." }
  }
  if (-not $free) { Fail "No free port found for $what. Close a program that uses ports $($candidates -join ', ') and try again." }
  return @{ Port = $free; Running = $false }
}

# Opens a new PowerShell window with a title that runs one npm command in the app folder and stays open.
# The ports go in as environment variables, which win over .env (the app and JARVIS never override them).
function Start-Window($title, $npmArgs) {
  $vars = "`$env:PORT='$script:port'; `$env:PLATFORM_URL='http://127.0.0.1:$script:port'; `$env:JARVIS_PORT='$script:jarvisPort'"
  $command = "`$Host.UI.RawUI.WindowTitle = '$title'; $vars; Set-Location -LiteralPath '$($AppDir -replace "'", "''")'; npm $npmArgs"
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

# --- Ports (remembered choice first, then .env, then 3027/3037/...) ---
$memoryDir = Join-Path $AppDir '.jarvis'
$memoryFile = Join-Path $memoryDir 'launcher-ports'
$remembered = @{}
if (Test-Path $memoryFile) {
  foreach ($line in Get-Content $memoryFile) { if ($line -match '^(\w+)=(\d+)$') { $remembered[$Matches[1]] = $Matches[2] } }
}
$app = Select-Port @($remembered['PORT'], (Get-EnvSetting 'PORT' '3000'), 3027, 3037, 3047, 3057, 3067) 'dgt' 'the DGT app'
$jarvis = Select-Port @($remembered['JARVIS_PORT'], (Get-EnvSetting 'JARVIS_PORT' '3100'), 3127, 3137, 3147, 3157) 'jarvis' 'JARVIS'
$port = $app.Port
$jarvisPort = $jarvis.Port
$appRunning = $app.Running
$jarvisRunning = $jarvis.Running
New-Item -ItemType Directory -Force $memoryDir | Out-Null
Set-Content -Path $memoryFile -Value @("PORT=$port", "JARVIS_PORT=$jarvisPort") -Encoding ASCII
$url = "http://localhost:$port"
Say "DGT app port: $port. JARVIS page port: $jarvisPort."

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
    Fail "The app did not start within 2 minutes. Look at the 'DGT app' window for the error message."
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
Say "Done. DGT is at $url and the JARVIS page at http://localhost:$jarvisPort"
Say "To stop: close the windows 'DGT app' and 'DGT JARVIS'."
Start-Sleep -Seconds 4
