@echo off
rem Double-click to serve Duel of Thrones on http://127.0.0.1:8124/
rem Close this window (or shut the PC down) to stop it.
cd /d "%~dp0"
node "%~dp0tools\serve.js" 8124
pause
