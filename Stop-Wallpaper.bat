@echo off
setlocal
set "ROOT=%~dp0"
set "EXE=%ROOT%host\bin\AsciiEyeWallpaper.exe"

if exist "%EXE%" (
    "%EXE%" --stop
)

tasklist /FI "IMAGENAME eq AsciiEyeWallpaper.exe" 2>nul | find /I "AsciiEyeWallpaper.exe" >nul
if not errorlevel 1 (
    timeout /t 1 /nobreak >nul
    taskkill /IM AsciiEyeWallpaper.exe /F >nul 2>&1
)

exit /b 0
