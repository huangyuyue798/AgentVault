'use strict';
const fs = require('fs');
const path = require('path');
const { ensureDir, exists } = require('./paths');

// 配置放在软件目录内（绿色版随 U 盘走）；若不可写则回退到用户主目录。
function configPaths(appDir) {
  const inApp = path.join(appDir, 'agent-vault.config.json');
  const inHome = path.join(require('os').homedir(), '.agent-vault', 'config.json');
  let writable = false;
  try {
    fs.accessSync(appDir, fs.constants.W_OK);
    writable = true;
  } catch { /* read-only app dir */ }
  return { primary: writable ? inApp : inHome, home: inHome, appDirWritable: writable };
}

const DEFAULT = {
  version: 1,
  archiveRoot: null,        // null = 使用软件目录下的「资料库」文件夹
  theme: 'classic',         // 界面主题：classic/wood/forest/sakura/midnight
  language: 'auto',         // 界面语言：auto（跟随系统）/ zh / en
  createdAt: null,
  injections: {},           // platformId -> [{scope, projectPath, target, backup, injectedAt}]
  cover: {
    mode: 'procedural',     // procedural（离线程序化）| dreamlite（AI 生成）
    python: 'python',
    dreamlite: {
      repo: '',             // DreamLite 仓库本地路径
      python: 'python',
      modelId: 'models/DreamLite-mobile',
      infer: 'infer_mobile.py',
      device: 'cuda',
      steps: 4,
      width: 0,
      height: 0
    }
  }
};

function load(appDir) {
  const cp = configPaths(appDir);
  let data = JSON.parse(JSON.stringify(DEFAULT));
  for (const p of [cp.home, cp.primary]) {
    if (p && exists(p)) {
      try {
        const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
        data = Object.assign(data, raw);
        if (raw.cover) {
          data.cover = Object.assign({}, DEFAULT.cover, raw.cover, {
            dreamlite: Object.assign({}, DEFAULT.cover.dreamlite, raw.cover.dreamlite || {})
          });
        }
        break;
      } catch { /* 配置损坏则用默认 */ }
    }
  }
  data.createdAt = data.createdAt || new Date().toISOString();
  return { data, configPath: cp.primary, appDirWritable: cp.appDirWritable };
}

function save(appDir, data) {
  const cp = configPaths(appDir);
  ensureDir(path.dirname(cp.primary));
  fs.writeFileSync(cp.primary, JSON.stringify(data, null, 2), 'utf8');
  return cp.primary;
}

// 默认归档根 = 软件所在目录下的「资料库」子文件夹。
// 绿色版拷到 U 盘 → <U盘>/AgentVault-win32/资料库；放桌面同理，资料与程序分开但一起搬走。
const DEFAULT_FOLDER = '资料库';

function defaultArchiveRoot(appDir) {
  return path.join(appDir, DEFAULT_FOLDER);
}

function resolveArchiveRoot(appDir, data) {
  return data.archiveRoot ? path.resolve(data.archiveRoot) : defaultArchiveRoot(appDir);
}

module.exports.DEFAULT_FOLDER = DEFAULT_FOLDER;
module.exports.defaultArchiveRoot = defaultArchiveRoot;

module.exports = { load, save, resolveArchiveRoot, configPaths };
