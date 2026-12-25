@echo off
chcp 65001 >nul
title SyncDeck - Dong bo Windows
where py >nul 2>nul
if %errorlevel%==0 (
  py -3 "%~dp0sync_gui.py" %*
) else (
  python "%~dp0sync_gui.py" %*
)
pause
