# Diesel Global Trading 2027 - puts a "DGT 2027" button (shortcut with the DGT icon) on the Windows desktop.
# Run once: double-click "Create desktop button.cmd" in this folder.
# Double-clicking the button runs start-dgt.ps1 from this folder. Run this again if the repo folder moves.

$ErrorActionPreference = 'Stop'
$launcherDir = $PSScriptRoot
$target = Join-Path $launcherDir 'start-dgt.ps1'
$icon = Join-Path $launcherDir 'dgt.ico'
$desktop = [Environment]::GetFolderPath('Desktop')
$link = Join-Path $desktop 'DGT 2027.lnk'

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($link)
$shortcut.TargetPath = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$shortcut.Arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$target`""
$shortcut.WorkingDirectory = Split-Path -Parent $launcherDir
$shortcut.IconLocation = "$icon,0"
$shortcut.Description = 'Start Diesel Global Trading 2027 (app + JARVIS) and open it in the browser'
$shortcut.Save()

Write-Host ''
Write-Host "Done: the button 'DGT 2027' is on your desktop ($link)." -ForegroundColor Green
Write-Host 'Double-click it to start the app and JARVIS and open http://localhost:3000.'
Write-Host ''
Start-Sleep -Seconds 5
