@echo off
title PC Command Center
cd /d "%~dp0"

if exist "dist\index.exe" (
    "dist\index.exe"
    pause
    exit /b
)
if exist "index.exe" (
    "index.exe"
    pause
    exit /b
)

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

echo Starting PC Command Center...
echo Keep this window open while using your phone remote.
echo.
start "" "http://localhost:3000/admin"
"%NODE_BIN%" server\index.js
pause