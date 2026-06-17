@echo off
REM Install the most-recent .vsix into the local VS Code.

setlocal enabledelayedexpansion
cd /d "%~dp0"

set "VSIX="
for /f "delims=" %%F in ('dir /b /o-d *.vsix 2^>nul') do (
    if not defined VSIX set "VSIX=%%F"
)

if not defined VSIX (
    echo No .vsix found. Run build-plugin.bat first.
    exit /b 1
)

echo Installing %VSIX% ...
call code --install-extension "%VSIX%"
exit /b %errorlevel%