'use strict';
/*
 * 全局发现：参考成熟注入器的做法，不只看 ~/.xxx，
 * 而是扫描所有固定盘符根、所有用户目录、AppData / LOCALAPPDATA、
 * 环境变量指定位置，以及 Cursor 打开过的项目（workspaceStorage）。
 * 这样即使配置目录被迁到 D:\ 或另一个 Windows 账户，也能找到。
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { exists } = require('./paths');

function uniq(arr) { return [...new Set(arr.filter(Boolean))]; }

// 列出所有就绪的固定盘符（Windows）。Node 无 DriveInfo，用检查 X:\ 是否存在替代。
function fixedDrives() {
  if (process.platform !== 'win32') return [];
  const found = [];
  for (let i = 0; i < 26; i++) {
    const root = String.fromCharCode(65 + i) + ':\\';
    try { if (fs.statSync(root).isDirectory()) found.push(root); } catch {}
  }
  return found;
}

// 所有用户目录（含当前用户与 C:\Users 下的其他账户）
function userHomes() {
  const homes = [os.homedir()];
  if (process.platform === 'win32') {
    const sys = process.env.SystemDrive || (os.homedir().slice(0, 2) || 'C:');
    const usersRoot = path.join(sys, 'Users');
    try {
      for (const d of fs.readdirSync(usersRoot, { withFileTypes: true })) {
        if (d.isDirectory() && !d.name.startsWith('Public') && d.name !== 'Default' && d.name !== 'Default User') {
          homes.push(path.join(usersRoot, d.name));
        }
      }
    } catch {}
  } else {
    const base = process.platform === 'darwin' ? '/Users' : '/home';
    try { for (const d of fs.readdirSync(base)) homes.push(path.join(base, d)); } catch {}
  }
  return uniq(homes);
}

function envDirs() {
  const keys = ['CODEX_HOME', 'APPDATA', 'LOCALAPPDATA', 'USERPROFILE', 'XDG_CONFIG_HOME'];
  const out = [];
  for (const k of keys) if (process.env[k]) out.push(process.env[k]);
  return uniq(out);
}

// 生成每个平台的候选根目录（这些位置的直接子目录就是要找的配置目录）
function candidateRoots() {
  const roots = [];
  const homes = userHomes();
  for (const h of homes) {
    roots.push(h, path.join(h, '.config'));
    if (process.platform === 'win32') {
      roots.push(path.join(h, 'AppData', 'Roaming'), path.join(h, 'AppData', 'Local'));
    }
  }
  for (const e of envDirs()) roots.push(e);
  for (const d of fixedDrives()) roots.push(d); // 盘符根：发现 D:\.codex 之类
  return uniq(roots).filter(exists);
}

// 每个平台要找的“标记目录名”（出现在某个候选根下即视为一处安装）
const MARKERS = {
  'claude-code': ['.claude'],
  'cursor': ['.cursor'],
  'workbuddy': ['.workbuddy', '.workbuddy-ai'],
  'codex': ['.codex'],
  'pi': ['.pi'],
  'dsh': ['.dsh'],
  'qcode': ['.qoder-cn', '.qoder'],
  'opencode': ['opencode'], // 位于 ~/.config/opencode
  'zcode': ['.zcode']
};

// opencode 的标记位于 <home>/.config 下，candidateRoots 已包含 .config 候选根

// Cursor 打开过的项目：workspaceStorage 里每个 workspace.json 记录 folder URI
function cursorWorkspaces() {
  const out = [];
  for (const h of userHomes()) {
    const bases = [
      path.join(h, 'AppData', 'Roaming', 'Cursor', 'User', 'workspaceStorage'),
      path.join(h, 'AppData', 'Local', 'Cursor', 'User', 'workspaceStorage'),
      path.join(h, '.config', 'Cursor', 'User', 'workspaceStorage')
    ];
    for (const base of bases) {
      if (!exists(base)) continue;
      try {
        for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
          if (!entry.isDirectory()) continue;
          const wj = path.join(base, entry.name, 'workspace.json');
          if (!exists(wj)) continue;
          try {
            const j = JSON.parse(fs.readFileSync(wj, 'utf8'));
            const uri = j.folder || (j.workspace && j.workspace.folder) || '';
            const m = String(uri).match(/^file:\/\/\/([^?#]+)/);
            if (m) {
              let p = decodeURIComponent(m[1]);
              if (/^\/[A-Za-z]:/.test(p)) p = p.slice(1); // /C:/... -> C:\...
              p = p.replace(/\//g, path.sep);
              if (exists(p)) out.push(p);
            }
          } catch {}
        }
      } catch {}
    }
  }
  return uniq(out);
}

// 主入口：发现某平台所有真实安装位置
function discover(platformId) {
  const markers = MARKERS[platformId];
  if (!markers) return [];
  const hits = [];
  for (const root of candidateRoots()) {
    for (const marker of markers) {
      const candidate = path.join(root, marker);
      if (!exists(candidate)) continue;
      // Skip nested duplicates where marker equals root name (e.g. root already .cursor)
      hits.push({
        platformId,
        root: candidate,             // 配置根目录，如 C:\Users\me\.codex
        source: root,                // 从哪个候选根发现的
        label: describeSource(root)
      });
    }
  }
  if (platformId === 'cursor') {
    for (const proj of cursorWorkspaces()) {
      hits.push({ platformId, root: proj, source: 'workspaceStorage', label: 'Cursor 打开过的项目', isProject: true });
    }
  }
  // 去重
  const seen = new Set();
  return hits.filter(h => { const k = h.root.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
}

function describeSource(root) {
  const home = os.homedir();
  if (root === home) return '当前用户主目录';
  if (root.toLowerCase() === (process.env.APPDATA || '').toLowerCase()) return 'AppData\\Roaming';
  if (root.toLowerCase() === (process.env.LOCALAPPDATA || '').toLowerCase()) return 'AppData\\Local';
  if (root.toLowerCase() === (process.env.CODEX_HOME || '').toLowerCase()) return 'CODEX_HOME';
  if (/^[A-Za-z]:\\?$/.test(root)) return '盘符根目录 ' + root;
  if (userHomes().some(h => h !== home && root.startsWith(h))) return '其他用户目录';
  if (root.endsWith('.config')) return 'XDG 配置目录';
  return root;
}

function discoverAll() {
  const out = {};
  for (const id of Object.keys(MARKERS)) out[id] = discover(id);
  return { platforms: out, drives: fixedDrives(), homes: userHomes(), candidates: candidateRoots() };
}

module.exports = { discover, discoverAll, fixedDrives, userHomes, candidateRoots, cursorWorkspaces };
