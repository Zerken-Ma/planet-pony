@echo off
setlocal
cd /d "%~dp0"
set "PYTHONHOME="
set "PYTHONPATH="
set "PATH=%CD%\app\TD\runtime\ffmpeg;%PATH%"
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0prepare.ps1"
if errorlevel 1 goto failed
set "PY=app\TD\runtime\python\python.exe"
"%PY%" -B -X utf8 bootstrap.py
if errorlevel 1 goto failed
"%PY%" -B -X utf8 app\workbench\run.py
if not errorlevel 1 exit /b 0
:failed
pause
exit /b 1
