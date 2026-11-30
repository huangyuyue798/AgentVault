#!/usr/bin/env bash
# 在 Linux 上运行：组装 AgentVault 便携目录。
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VER="45.5.0"
MIRROR="${ELECTRON_MIRROR:-https://npmmirror.com/mirrors/electron/}"
CACHE="$ROOT/build/.cache"
OUT="$ROOT/../dist/AgentVault-linux"
ZIP="electron-v${VER}-linux-x64.zip"

mkdir -p "$CACHE" "$OUT"
if [ ! -f "$CACHE/$ZIP" ]; then
  echo "下载 $ZIP"
  curl -sSL -o "$CACHE/$ZIP" "$MIRROR$VER/$ZIP"
fi
WORK="$CACHE/linux-x64"
rm -rf "$WORK"; mkdir -p "$WORK"
tar -xf "$CACHE/$ZIP" -C "$WORK" 2>/dev/null || unzip -o -q "$CACHE/$ZIP" -d "$WORK"

cp -a "$WORK/." "$OUT/"
rm -f "$OUT/resources/default_app.asar"
mkdir -p "$OUT/resources/app"
cp "$ROOT/package.json" "$OUT/resources/app/package.json"
cp -R "$ROOT/src" "$OUT/resources/app/src"
chmod +x "$OUT/electron" 2>/dev/null || true
cat > "$OUT/AgentVault.desktop" <<EOF
[Desktop Entry]
Name=AgentVault
Exec=$(dirname "$(readlink -f "$0")")/electron
Type=Application
EOF
echo "完成：$OUT"
echo "运行：$OUT/electron ；归档根目录 = 该文件夹。"
