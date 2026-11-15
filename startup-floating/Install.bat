@echo off
setlocal
chcp 65001 >nul
echo RPEN++ floating startup patch - official 0.14.1 only
echo Close the editor first. Paste the program folder containing RePhiEdit-Next.exe.
set /p "RPEN_TARGET=Program folder: "
if not defined RPEN_TARGET exit /b 1
set "RPEN_TARGET=%RPEN_TARGET:"=%"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0patch.ps1" -Action Install -Target "%RPEN_TARGET%"
if errorlevel 1 (echo Installation failed. Read the message above.) else (echo Installation complete. Keep the printed backup folder for recovery.)
pause
