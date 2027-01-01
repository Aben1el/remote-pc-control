@echo off
title Relay
cd /d "%~dp0"

if exist "dist\index.exe" goto launch_relay
if exist "index.exe" goto launch_relay

set "NODE_BIN="
where node >nul 2>&1 && set "NODE_BIN=node"
if not defined NODE_BIN if exist "%ProgramFiles%\nodejs\node.exe" set "NODE_BIN=%ProgramFiles%\nodejs\node.exe"
if not defined NODE_BIN if exist "%ProgramFiles(x86)%\nodejs\node.exe" set "NODE_BIN=%ProgramFiles(x86)%\nodejs\node.exe"
if not defined NODE_BIN if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "NODE_BIN=%LOCALAPPDATA%\Programs\nodejs\node.exe"
if not defined NODE_BIN if defined NVM_SYMLINK if exist "%NVM_SYMLINK%\node.exe" set "NODE_BIN=%NVM_SYMLINK%\node.exe"

if not defined NODE_BIN (
    echo Node.js was not found on this PC.
    echo Please install Node.js LTS from https://nodejs.org
    echo Then close this window and double-click start-server.bat again.
    pause
    exit /b 1
)

if /i not "%NODE_BIN%"=="node" (
    for %%I in ("%NODE_BIN%") do set "PATH=%%~dpI;%PATH%"
)

if not exist "node_modules\qrcode" (
    echo Installing dependencies...
    call npm install
)

:launch_relay
echo Restarting Relay with latest files...
powershell -NoProfile -WindowStyle Hidden -Command "Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }; Get-CimInstance Win32_Process | Where-Object { ($_.Name -eq 'node.exe' -and $_.CommandLine -like '*server*index.js*') -or ($_.Name -eq 'index.exe' -and $_.ExecutablePath -like '*remote-pc-control*') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }" >nul 2>&1
timeout /t 1 /nobreak >nul
wscript.exe //nologo "%~dp0run_hidden.vbs"
powershell -NoProfile -WindowStyle Hidden -Command "$deadline = (Get-Date).AddSeconds(6); while ((Get-Date) -lt $deadline) { try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:3000/api/health' -TimeoutSec 1; if ($r.StatusCode -eq 200) { break } } catch {}; Start-Sleep -Milliseconds 250 }" >nul 2>&1
start "" "http://localhost:3000/admin"
exit /b 0