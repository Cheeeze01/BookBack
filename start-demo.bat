@echo off
cd /d "%~dp0"
echo Bookbag demo: http://localhost:8000
echo Close this window to stop. No API key or packages required.
start "" http://localhost:8000
python -m http.server 8000 --bind 127.0.0.1 --directory web
pause
