@echo off
cd /d "%~dp0"
if not exist node_modules\qrcode\package.json (
  call npm.cmd ci --ignore-scripts
  if errorlevel 1 goto failed
)
start "" http://127.0.0.1:4782/?ref=operator01
node server.js
:failed
pause
