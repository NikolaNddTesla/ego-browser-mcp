@echo off
setlocal
echo Ego Lite MCP - local check and configuration
echo.
where.exe node.exe >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 22 or newer, then open this file again.
  goto failed
)
node.exe "%~dp0dist\server.js" --doctor
if errorlevel 1 goto failed
echo.
echo === mcp-mux: copy this JSON to edit_server ===
node.exe "%~dp0dist\server.js" --config mux
if errorlevel 1 goto failed
echo.
echo === Other stdio clients: merge this entry into mcpServers ===
node.exe "%~dp0dist\server.js" --config stdio
if errorlevel 1 goto failed
echo.
echo Keep this folder in place. No client settings were changed.
if /i not "%~1"=="--no-pause" pause
exit /b 0
:failed
echo See README.md for setup and troubleshooting.
if /i not "%~1"=="--no-pause" pause
exit /b 1
