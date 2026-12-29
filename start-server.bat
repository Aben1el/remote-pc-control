@echo off
cd /d "%~dp0"
if exist "dist\index.exe" (
    "dist\index.exe"
) else if exist "index.exe" (
    "index.exe"
) else (
    node server\index.js
)
pause