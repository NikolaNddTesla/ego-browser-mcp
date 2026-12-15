@echo off
setlocal
echo Ego Browser MCP - local check and configuration
echo.
where.exe node.exe >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 22 or newer, then open this file again.
  goto failed
)
node.exe "%~dp0dist\server.js" --doctor >nul
if errorlevel 1 goto failed
echo.
echo === Ready. Add ego-browser-mcp to your MCP client's mcpServers configuration. ===
node.exe "%~dp0dist\server.js" --config
if errorlevel 1 goto failed
echo.
echo For clients with a setup form, select stdio and use command, args and env above.
echo Keep this folder in place. No client settings were changed.
if /i not "%~1"=="--no-pause" pause
exit /b 0
:failed
echo See README.md for setup and troubleshooting.
if /i not "%~1"=="--no-pause" pause
exit /b 1
