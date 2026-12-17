@echo off
setlocal
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  echo First run: python -m venv .venv
  echo Then: .venv\Scripts\python.exe -m pip install -r requirements-lock.txt
  pause
  exit /b 1
)
for %%F in ("server\__init__.py" "server\ai.py" "server\app.py" "server\accounts.py" "server\catalog.py" "server\discussion.py" "server\turns.py" "server\dialogue.py" "server\grounding.py" "server\rag.py" "scripts\check_ai.py") do (
  if not exist "%%~F" (
    echo Missing source file: %%~F
    echo Extract the COMPLETE Ver22 ZIP into a NEW folder and try again.
    pause
    exit /b 1
  )
)
if not exist ".env" (
  copy /y ".env.gemini.example" ".env" >nul
  echo Created .env. Enter your Gemini API key, save, and run this file again.
  start "" notepad.exe ".env"
  pause
  exit /b 1
)
set AI_MODE=live
set AI_PROVIDER=gemini
set ENABLE_TEST_ACCOUNTS=1
.venv\Scripts\python.exe -m scripts.check_ai --config-only
if errorlevel 1 (
  echo Check the error above: restore missing files or fix .env as indicated.
  echo Do not use start-test.bat for real AI.
  pause
  exit /b 1
)
echo Bookbag Gemini: http://localhost:8000
echo Settings checked. Actual API access is checked on the first request.
start "" http://localhost:8000
.venv\Scripts\python.exe -m uvicorn server.app:app --host 127.0.0.1 --port 8000
pause
