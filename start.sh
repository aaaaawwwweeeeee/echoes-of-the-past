#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"

echo "============================================"
echo "  某年今日的你 - 一键启动"
echo "============================================"
echo

if ! command -v node >/dev/null 2>&1; then
  echo "[错误] 未检测到 Node.js，请先安装 Node.js 22.13 或更高版本：https://nodejs.org/"
  exit 1
fi

NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [ "$NODE_MAJOR" -lt 22 ]; then
  echo "[警告] 当前 Node.js 版本为 $(node -v)，建议升级到 22.13 或更高版本（推荐 24 LTS）。"
fi

if [ ! -d node_modules ]; then
  echo "首次运行：正在安装依赖，请稍候..."
  npm install --no-fund --no-audit
fi

if [ ! -f dist/index.html ]; then
  echo "首次运行：正在构建页面..."
  npm run build
fi

echo "正在启动服务，稍后会自动打开浏览器..."
echo "浏览器地址：http://localhost:8787"
echo "按 Ctrl+C 即可停止服务。"
echo
OPEN_BROWSER=1 node server/index.js
