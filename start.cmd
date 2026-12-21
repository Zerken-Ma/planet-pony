@echo off
setlocal
cd /d "%~dp0"
set "PYTHONPATH="
set "PYTHONHOME="
if not exist ".venv\Scripts\python.exe" (
  python -m venv .venv
  if errorlevel 1 goto failed
)
set "PY=.venv\Scripts\python.exe"
"%PY%" -c "import flask, PIL, waitress; from pathlib import Path; assert Path('.venv/installed.txt').read_bytes()==Path('requirements.txt').read_bytes()" >nul 2>&1
if errorlevel 1 (
  "%PY%" -m pip install -r requirements.txt
  if errorlevel 1 goto failed
  copy /Y requirements.txt .venv\installed.txt >nul
)
echo Open the local URL shown below. Press Ctrl+C to stop.
"%PY%" app.py
if not errorlevel 1 exit /b 0
:failed
echo Check Python 3.12+, installation output and port availability.
pause
exit /b 1
