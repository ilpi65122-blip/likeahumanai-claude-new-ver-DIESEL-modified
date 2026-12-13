@echo off
rem Puts the "DGT 2027" button on the Windows desktop (run once).
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-desktop-shortcut.ps1"
