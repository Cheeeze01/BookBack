@echo off
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  echo First run: python -m venv .venv
  echo Then: .venv\Scripts\python.exe -m pip install -r requirements-lock.txt
  pause
  exit /b 1
)
echo Bookbag server: http://localhost:8000
start "" http://localhost:8000
.venv\Scripts\python.exe -m uvicorn server.app:app --host 127.0.0.1 --port 8000
pause
