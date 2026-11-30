'use strict';
/*
 * 生成绿色便携版：把 Electron 官方预编译二进制 + 应用源码组装成三平台可运行包。
 * 每个平台包结构遵循 Electron 官方“手动打包”约定：
 *   <包根>/resources/app/{package.json,src}
 * 归档根目录 = 可执行文件所在目录（见 src/core/paths.js），因此拷到 U 盘即归档到 U 盘。
 *
 * 用法：
 *   node build/build.js --platform win32|darwin|linux|all
 *   （macOS/Linux 需要对应平台的 Electron 二进制，脚本会从镜像下载到 build/.cache）
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, '..', 'dist');
const CACHE = path.join(__dirname, '.cache');
const VERSION = '45.5.0';
const MIRROR = process.env.ELECTRON_MIRROR || 'https://npmmirror.com/mirrors/electron/';

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}

function download(url, dest) {
  if (fs.existsSync(dest)) return dest;
  console.log('  下载 ' + url);
  const r = execFileSync('curl', ['-sSL', '--ssl-no-revoke', '-o', dest, url], { stdio: 'inherit' });
  return dest;
}

function unzip(zip, dest) {
  console.log('  解压到 ' + dest);
  fs.mkdirSync(dest, { recursive: true });
  try {
    execFileSync('unzip', ['-o', '-q', zip, '-d', dest], { stdio: 'inherit' });
  } catch {
    // Windows 无 unzip 时用 PowerShell
    execFileSync('powershell', ['-NoProfile', '-Command',
      `Expand-Archive -LiteralPath '${zip}' -DestinationPath '${dest}' -Force`],
      { stdio: 'inherit', shell: true });
  }
}

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

// 生成额外的命令行/MCP 辅助文件（随包分发）
function writeToolingFiles(outDir, platform, exeName) {
  const isWin = platform === 'win32';
  const appRel = isWin ? 'resources/app' : (platform === 'darwin' ? 'AgentVault.app/Contents/Resources/app' : 'resources/app');
  const cliRel = appRel + '/src/cli/av.js';
  const mcpRel = appRel + '/src/mcp/server.js';
  const rootEnv = isWin ? '%~dp0资料库' : '$(dirname "$0")/资料库';

  // CLI 启动脚本
  if (isWin) {
    fs.writeFileSync(path.join(outDir, 'av.bat'),
`@echo off
set AGENTVAULT_ROOT=%~dp0资料库
node "%~dp0${cliRel.replace(/\//g, '\\')}" %*
`);
  } else {
    const sh = path.join(outDir, 'av');
    fs.writeFileSync(sh,
`#!/bin/sh
export AGENTVAULT_ROOT="${rootEnv}"
node "$(dirname "$0")/${cliRel}" "$@"
`);
    try { fs.chmodSync(sh, 0o755); } catch {}
  }

  // MCP 配置示例：args 必须是绝对路径（MCP 客户端的 cwd 不可控）。
  // 用占位符提示替换；不设 AGENTVAULT_ROOT 时，server 会按自身位置自动推算到本包的「资料库」。
  const mcpConfig = {
    _note: '把下面 args 里的 REPLACE_WITH_PACKAGE_DIR 改成「本文件夹」的绝对路径。不设 env 时 server 会自动使用本包下的 资料库 目录。',
    mcpServers: {
      agentvault: {
        command: 'node',
        args: [ 'REPLACE_WITH_PACKAGE_DIR/' + mcpRel ],
        env: {}
      }
    }
  };
  fs.writeFileSync(path.join(outDir, 'mcp-config.example.json'), JSON.stringify(mcpConfig, null, 2));

  fs.writeFileSync(path.join(outDir, 'README-使用说明.txt'),
`AgentVault 绿色便携版 (${platform} ${VERSION})

用法：
1. 直接运行 ${isWin ? exeName + '.exe' : (platform === 'darwin' ? 'AgentVault.app' : exeName)} 启动软件。
2. 默认归档根目录 = 本文件夹下的「资料库」，拷到 U 盘即归档到 U 盘。
3. 在「Skill 注入」里把归档规则写入各 Agent 平台；或配置 MCP 让 Agent 原生调用。
4. 资料库结构：<资料库>/<项目名>/ 放产物，<资料库>/MEMORY.md 存长期记忆。

新增能力：
- 全文搜索 / 时间线 / 一键封面 / Markdown 编辑器 / Git 同步 / Ctrl+K 命令面板
- 命令行：${isWin ? '双击 av.bat 或执行 av.bat status' : './av status'}（需系统安装 Node.js）
  ${isWin ? '例：av.bat search 关键词　av.bat memory 要记住的内容' : '例：./av search 关键词　./av memory 要记住的内容'}
- MCP：参考 mcp-config.example.json 把 AgentVault 接入 MCP 客户端，
  工具脚本在 ${mcpRel}（需系统安装 Node.js）。

说明：本包由 Electron 官方预编译二进制 + AgentVault 应用源码组装，未修改 Electron 本体。
`);
}

function assemble(distDir, outDir, exeName, platform) {
  console.log('  组装应用 → ' + outDir);
  // 清理旧包，避免残留文件占用导致 EBUSY
  if (fs.existsSync(outDir)) {
    try { fs.rmSync(outDir, { recursive: true, force: true }); }
    catch (e) { console.log('  （旧包未清空，可能被占用：' + e.message + '）'); }
  }
  fs.mkdirSync(outDir, { recursive: true });
  copyDir(distDir, outDir);
  // 移除默认示例应用，放入我们的应用
  const resDir = path.join(outDir, 'resources');
  fs.mkdirSync(resDir, { recursive: true });
  const defaultAsar = path.join(resDir, 'default_app.asar');
  if (fs.existsSync(defaultAsar)) fs.unlinkSync(defaultAsar);
  const appDir = path.join(resDir, 'app');
  fs.mkdirSync(appDir, { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(appDir, 'package.json'));
  copyDir(path.join(ROOT, 'src'), path.join(appDir, 'src'));
  // 应用图标资源（标题栏/窗口图标）
  const assetsDir = path.join(ROOT, 'assets');
  if (fs.existsSync(assetsDir)) copyDir(assetsDir, path.join(appDir, 'assets'));

  // 保留官方 electron 可执行文件原名（更稳妥），另建一个易识别的启动别名
  const bin = platform === 'win32' ? 'electron.exe' : (platform === 'darwin' ? 'Contents/MacOS/Electron' : 'electron');
  const alias = platform === 'win32' ? exeName + '.exe' : exeName;
  const binPath = path.join(outDir, bin);
  if (fs.existsSync(binPath) && platform !== 'darwin') {
    fs.copyFileSync(binPath, path.join(outDir, alias));
    if (platform !== 'win32') fs.chmodSync(path.join(outDir, alias), 0o755);
  }
  writeToolingFiles(outDir, platform, exeName);
  console.log('  完成：' + outDir);
}

// macOS：zip 内是完整的 Electron.app 包。复制它并正规改名为 AgentVault.app，
// 把应用放进 Contents/Resources/app，并改写 Info.plist 的四个标识字段。
function assembleMac(electronApp, outBundle) {
  console.log('  组装 macOS 应用包 → ' + outBundle);
  if (fs.existsSync(outBundle)) fs.rmSync(outBundle, { recursive: true, force: true });
  copyDir(electronApp, outBundle);
  const contents = path.join(outBundle, 'Contents');
  const resDir = path.join(contents, 'Resources');
  const defaultAsar = path.join(resDir, 'default_app.asar');
  if (fs.existsSync(defaultAsar)) fs.unlinkSync(defaultAsar);
  const appDir = path.join(resDir, 'app');
  fs.mkdirSync(appDir, { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(appDir, 'package.json'));
  copyDir(path.join(ROOT, 'src'), path.join(appDir, 'src'));
  // 应用图标资源（标题栏/窗口图标）
  const assetsDir = path.join(ROOT, 'assets');
  if (fs.existsSync(assetsDir)) copyDir(assetsDir, path.join(appDir, 'assets'));

  const plist = path.join(contents, 'Info.plist');
  let p = fs.readFileSync(plist, 'utf8');
  p = p.replace(/<string>Electron<\/string>/g, '<string>AgentVault</string>')
       .replace(/com\.github\.Electron/g, 'com.agentvault.app');
  fs.writeFileSync(plist, p, 'utf8');

  const exe = path.join(contents, 'MacOS', 'Electron');
  if (fs.existsSync(exe)) {
    fs.renameSync(exe, path.join(contents, 'MacOS', 'AgentVault'));
    fs.chmodSync(path.join(contents, 'MacOS', 'AgentVault'), 0o755);
  }
  writeToolingFiles(path.dirname(outBundle), 'darwin', 'AgentVault');
  console.log('  完成：' + outBundle);
}

function build(platform) {
  const outDir = path.join(OUT, 'AgentVault-' + platform);
  console.log('\n=== 构建 ' + platform + ' ===');
  if (platform === 'win32') {
    // electron 装在全局：通过 npm root -g 定位
    let dist;
    try {
      dist = path.join(path.dirname(require.resolve('electron')), 'dist');
    } catch {
      let gRoot;
      try {
        gRoot = execFileSync('npm', ['root', '-g'], { encoding: 'utf8', shell: true }).trim();
      } catch {
        gRoot = path.join(path.dirname(process.execPath), 'node_modules');
      }
      dist = path.join(gRoot, 'electron', 'dist');
    }
    if (!fs.existsSync(path.join(dist, 'electron.exe'))) {
      throw new Error('找不到 Electron 二进制：' + dist);
    }
    assemble(dist, outDir, 'AgentVault', 'win32');
    return;
  }

  const zipName = `electron-v${VERSION}-${platform === 'darwin' ? 'darwin-arm64' : 'linux-x64'}.zip`;
  fs.mkdirSync(CACHE, { recursive: true });
  const zip = path.join(CACHE, zipName);
  download(MIRROR + VERSION + '/' + zipName, zip);
  const unpacked = path.join(CACHE, zipName.replace('.zip', ''));
  if (!fs.existsSync(unpacked)) { fs.mkdirSync(unpacked, { recursive: true }); unzip(zip, unpacked); }
  if (platform === 'darwin') {
    const electronApp = path.join(unpacked, 'Electron.app');
    if (!fs.existsSync(electronApp)) throw new Error('未找到 Electron.app：' + electronApp);
    fs.mkdirSync(outDir, { recursive: true });
    assembleMac(electronApp, path.join(outDir, 'AgentVault.app'));
  } else {
    assemble(unpacked, outDir, 'AgentVault', 'linux');
  }
}

(function main() {
  const p = arg('platform', 'win32');
  fs.mkdirSync(OUT, { recursive: true });
  if (p === 'all') { ['win32', 'darwin', 'linux'].forEach(build); }
  else build(p);
  console.log('\n输出目录：' + OUT);
})();
