'use strict';
/*
 * CLI / MCP 共用的归档根解析。
 *
 * 背景：paths.getAppDir(true) 依赖 process.execPath（Electron 可执行文件路径）。
 * 但 CLI 与 MCP 是由外部 node 启动的独立进程，process.execPath 指向系统 node.exe，
 * 直接用 getAppDir(true) 会把归档根算到 Node 安装目录去（严重错误）。
 * 因此这里改为从「本模块所在目录」向上推算软件目录。
 *
 * 优先级：--root 显式参数 > 环境变量 AGENTVAULT_ROOT > 配置 archiveRoot > 默认 <软件目录>/资料库
 */
const fs = require('fs');
const path = require('path');
const cfg = require('./config');

// 从 src/core 向上找 resources/app，返回包根（即 exe 所在目录、资料库所在的目录）
function detectPackageRoot(fromDir) {
  let d = path.resolve(fromDir);
  for (let i = 0; i < 10; i++) {
    if (path.basename(d).toLowerCase() === 'app') {
      const parent = path.dirname(d);
      if (path.basename(parent).toLowerCase() === 'resources') return path.dirname(parent);
    }
    const p = path.dirname(d);
    if (p === d) break;
    d = p;
  }
  return null;
}

// 软件目录：包内 = 包根；源码态 = 项目根（含 package.json 的目录）
function appDirForTool(moduleDir) {
  const pkgRoot = detectPackageRoot(moduleDir);
  if (pkgRoot) return pkgRoot;
  let d = path.resolve(moduleDir);
  for (let i = 0; i < 10; i++) {
    if (fs.existsSync(path.join(d, 'package.json'))) return d;
    const p = path.dirname(d);
    if (p === d) break;
    d = p;
  }
  return path.resolve(moduleDir, '..', '..');
}

// 相对路径以软件目录为基准解析，而不是进程的 cwd（MCP 客户端的 cwd 不可控）
function absolutize(p, appDir) {
  if (!p) return null;
  return path.isAbsolute(p) ? path.resolve(p) : path.resolve(appDir, p);
}

function resolveToolRoot(argv, env, moduleDir) {
  const a = argv || [];
  const e = env || {};
  const appDir = appDirForTool(moduleDir || __dirname);

  // 1. 命令行 --root 优先级最高（显式覆盖环境变量）
  const ri = a.indexOf('--root');
  if (ri >= 0 && a[ri + 1]) return { root: absolutize(a[ri + 1], appDir), appDir, source: '--root' };
  // 2. 环境变量
  if (e.AGENTVAULT_ROOT) return { root: absolutize(e.AGENTVAULT_ROOT, appDir), appDir, source: 'env' };
  // 3. 配置文件 / 默认
  const { data } = cfg.load(appDir);
  return { root: cfg.resolveArchiveRoot(appDir, data), appDir, source: data.archiveRoot ? 'config' : 'default' };
}

module.exports = { resolveToolRoot, appDirForTool, detectPackageRoot };
