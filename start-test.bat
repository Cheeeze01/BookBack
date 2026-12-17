@echo off
setlocal
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  echo First run: python -m venv .venv
  echo Then: .venv\Scripts\python.exe -m pip install -r requirements-lock.txt
  pause
  exit /b 1
)
set ENABLE_TEST_ACCOUNTS=1
set AI_MODE=demo
echo Bookbag test: http://localhost:8000
echo Reader: reader / ReaderTest!2026
start "" http://localhost:8000
.venv\Scripts\python.exe -m uvicorn server.app:app --host 127.0.0.1 --port 8000
pause
