@echo off
setlocal
cd /d "%~dp0"
echo Install FFmpeg 9.1 in this project only [114 MiB].
choice /C YN /M "Download from GitHub"
if errorlevel 2 exit /b 0
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0prepare.ps1" -Video
if errorlevel 1 goto failed
echo Ready. Restart PathPony.
pause
exit /b 0
:failed
pause
exit /b 1
