@echo off
setlocal
pushd "%~dp0" || exit /b 1
title FrameBoard
chcp 65001 >nul
if not exist "runtime\python.exe" (
  echo Please extract the Windows x64 release ZIP first. See README.md.
  pause
  exit /b 1
)
"runtime\python.exe" -X utf8 -B launch.py
if errorlevel 1 pause
popd
