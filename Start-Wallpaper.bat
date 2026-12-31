@echo off
setlocal
set "ROOT=%~dp0"
set "EXE=%ROOT%host\bin\AsciiEyeWallpaper.exe"

if not exist "%EXE%" (
    echo [ASCII Eye] Building native wallpaper host...
    powershell -NoProfile -ExecutionPolicy Bypass -File "%ROOT%host\build.ps1"
    if errorlevel 1 (
        echo [ASCII Eye] Build failed.
        pause
        exit /b 1
    )
)

start "" "%EXE%"
exit /b 0
