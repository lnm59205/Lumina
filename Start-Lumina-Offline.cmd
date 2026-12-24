@echo off
cd /d "%~dp0"
"LuminaTranslate\.venv\Scripts\python.exe" -B "LuminaOffline.py"
if errorlevel 1 pause
