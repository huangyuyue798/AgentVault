#!/usr/bin/env bash
# 在 macOS 上运行：用原生 Electron 二进制组装 AgentVault.app（符号链接完整保留）。
# 用法： bash build/build-mac.sh [arm64|x64]
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ARCH="${1:-arm64}"
VER="45.5.0"
MIRROR="${ELECTRON_MIRROR:-https://npmmirror.com/mirrors/electron/}"
CACHE="$ROOT/build/.cache"
OUT="$ROOT/../dist/AgentVault-darwin"
ZIP="electron-v${VER}-darwin-${ARCH}.zip"

mkdir -p "$CACHE" "$OUT"
if [ ! -f "$CACHE/$ZIP" ]; then
  echo "下载 $ZIP"
  curl -sSL -o "$CACHE/$ZIP" "$MIRROR$VER/$ZIP"
fi
WORK="$CACHE/mac-$ARCH"
rm -rf "$WORK"; mkdir -p "$WORK"
ditto -x -k "$CACHE/$ZIP" "$WORK"

APP="$OUT/AgentVault.app"
rm -rf "$APP"
cp -R "$WORK/Electron.app" "$APP"

RES="$APP/Contents/Resources"
rm -f "$RES/default_app.asar"
mkdir -p "$RES/app"
cp "$ROOT/package.json" "$RES/app/package.json"
cp -R "$ROOT/src" "$RES/app/src"

# 改写包标识
sed -i '' 's/<string>Electron<\/string>/<string>AgentVault<\/string>/g' "$APP/Contents/Info.plist"
sed -i '' 's/com\.github\.Electron/com.agentvault.app/g' "$APP/Contents/Info.plist"
if [ -f "$APP/Contents/MacOS/Electron" ]; then
  mv "$APP/Contents/MacOS/Electron" "$APP/Contents/MacOS/AgentVault"
  chmod +x "$APP/Contents/MacOS/AgentVault"
fi
# 修复 Helper 可执行文件名一致性（PLIST 的 CFBundleExecutable 仍可能为 Electron，保持原名即可）
echo "完成：$APP"
echo "把 AgentVault.app 拷到 U 盘或任意目录，双击运行；归档根目录 = 其所在目录。"
