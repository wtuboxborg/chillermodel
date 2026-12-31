@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Starting GLB 3D viewer at http://127.0.0.1:8765/
python -m http.server 8765
pause
