'use strict';
const path = require('path');
const fs = require('fs');
const os = require('os');

// 软件所在目录：绿色版 = exe 所在文件夹；开发态 = 项目根目录。
// 归档默认根目录就是它 —— 软件放 U 盘，归档就落 U 盘；放桌面，就落桌面。
function getAppDir(isPackaged) {
  if (!isPackaged) return path.resolve(__dirname, '..', '..');
  const exe = process.execPath;
  // macOS：可执行文件在 Foo.app/Contents/MacOS/ 内，软件目录取 .app 的父目录，
  // 这样把 AgentVault.app 拷进 U 盘，归档就落在 U 盘根目录。
  if (process.platform === 'darwin' && /\.app[\\/]Contents[\\/]MacOS/.test(exe)) {
    const idx = exe.lastIndexOf('.app');
    const appBundle = exe.slice(0, idx + 4); // 含 .app
    return path.dirname(appBundle);
  }
  return path.dirname(exe);
}

function home() { return os.homedir(); }

// 统一用正斜杠写入 skill 文本，Windows/macOS/Linux 都能识别。
function skillPath(p) { return p.split(path.sep).join('/'); }

function ensureDir(p) {
  fs.mkdirSync(p, { recursive: true });
  return p;
}

function exists(p) {
  try { fs.accessSync(p); return true; } catch { return false; }
}

function safeJoin(base, rel) {
  const resolved = path.resolve(base, rel);
  if (resolved !== base && !resolved.startsWith(base + path.sep)) {
    throw new Error('路径越界: ' + rel);
  }
  return resolved;
}

function platformLabel(platform) {
  return ({ win32: 'Windows', darwin: 'macOS', linux: 'Linux' })[platform] || platform;
}

module.exports = { getAppDir, home, skillPath, ensureDir, exists, safeJoin, platformLabel };
