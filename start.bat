@echo off
title CompoundIQ - Long-Term Investing Terminal
echo Starting CompoundIQ live proxy server on http://localhost:8765 ...
start "" "http://localhost:8765"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server.ps1" -Port 8765
