@echo off
setlocal
chcp 65001 >nul
echo RPEN++ floating startup patch recovery
echo Close the editor first. Paste the same program folder used for installation.
set /p "RPEN_TARGET=Program folder: "
if not defined RPEN_TARGET exit /b 1
set "RPEN_TARGET=%RPEN_TARGET:"=%"
echo Paste the exact backup folder printed during installation.
set /p "RPEN_BACKUP=Backup folder: "
if not defined RPEN_BACKUP exit /b 1
set "RPEN_BACKUP=%RPEN_BACKUP:"=%"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0patch.ps1" -Action Restore -Target "%RPEN_TARGET%" -Backup "%RPEN_BACKUP%"
if errorlevel 1 (echo Recovery refused or failed. Read the message above. Keep your backup.) else (echo Original files restored. Backup retained.)
pause
