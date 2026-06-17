@echo off
REM Build the VS Code extension into a distributable .vsix.

setlocal
cd /d "%~dp0"

echo === GenAI LOC Tracker (VS Code) — build ===
echo.

if not exist node_modules (
    echo Installing npm dependencies...
    call npm install || goto :fail
)

echo Compiling TypeScript...
call npx tsc -p ./ || goto :fail

echo Packaging extension...
call npx vsce package --no-yarn || goto :fail

echo.
echo === Build complete ===
dir /b *.vsix
exit /b 0

:fail
echo.
echo === Build FAILED ===
exit /b 1