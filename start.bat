@echo off
chcp 65001 >nul
title 某年今日的你
cd /d "%~dp0"

echo ============================================
echo   某年今日的你 - 一键启动
echo ============================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [错误] 未检测到 Node.js，请先安装 Node.js 22.13 或更高版本：https://nodejs.org/
  echo.
  pause
  exit /b 1
)

where npm >nul 2>nul
if errorlevel 1 (
  echo [错误] 未检测到 npm，请重新安装 Node.js。
  echo.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo 首次运行：正在安装依赖，请稍候...
  call npm install --no-fund --no-audit
  if errorlevel 1 (
    echo.
    echo [错误] 依赖安装失败，请检查网络后重试。
    pause
    exit /b 1
  )
)

if not exist "dist\index.html" (
  echo 首次运行：正在构建页面...
  call npm run build
  if errorlevel 1 (
    echo.
    echo [错误] 页面构建失败，请查看上方报错信息。
    pause
    exit /b 1
  )
)

echo 正在启动服务，稍后会自动打开浏览器...
echo 浏览器地址：http://localhost:8787
echo 关闭本窗口或按 Ctrl+C 即可停止服务。
echo.
set OPEN_BROWSER=1
node server\index.js
echo.
echo 服务已停止。
pause
