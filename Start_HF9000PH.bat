@echo off
title G4ADF HF-9000PH local server
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found on this computer.
  echo Please install it from https://nodejs.org and start this file again.
  pause
  exit /b
)
node "%~dp0HF9000PH_Server.js"
pause
