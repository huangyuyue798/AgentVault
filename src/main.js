'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');

const cfg = require('./core/config');
const paths = require('./core/paths');
const platforms = require('./core/platforms');
const injector = require('./core/injector');
const archive = require('./core/archive');
const covers = require('./core/covers');
const discovery = require('./core/discovery');
const targets = require('./core/targets');
const { render, renderBlock } = require('./core/skill-template');
const memoryImport = require('./core/memory-import');
const searchCore = require('./core/search');
const timelineCore = require('./core/timeline');
const summarize = require('./core/summarize');
const conflict = require('./core/conflict');
const gitsync = require('./core/gitsync');
const locale = require('./core/locale');

const APP_DIR = paths.getAppDir(app.isPackaged);
let win = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1160, height: 800, minWidth: 900, minHeight: 620,
    title: 'AgentVault',
    icon: path.join(__dirname, '..', 'assets', process.platform === 'win32' ? 'app.ico' : 'icon-256.png'),
    frame: false,                 // 去掉系统边框/标题栏，用自绘标题栏
    transparent: false,
    backgroundColor: '#f6f7f9',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });
  // macOS 无边框窗口保留红绿灯；这里用自绘按钮，隐藏原生关闭组
  if (process.platform === 'darwin' && win.setWindowButtonVisibility) {
    try { win.setWindowButtonVisibility(false); } catch {}
  }
  win.loadFile(path.join(__dirname, 'ui', 'index.html'));
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);  // 干掉 File/Edit/View/Window 默认菜单栏
  locale.setAppLocaleGetter(() => app.getLocale());
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

function ok(data) { return { ok: true, data }; }
function fail(e) { return { ok: false, error: (e && e.message) || String(e) }; }
// ipcMain.handle 的回调第一个参数是 IpcMainEvent，必须剥掉，否则带参 handler 会把事件对象当参数。
// 必须 async + await：否则 async handler 返回的 Promise 会被直接塞进 { ok, data }，
// Electron IPC 结构化克隆时无法克隆 Promise → "An object could not be cloned"。
function wrap(fn) {
  return async (event, ...args) => {
    try { return ok(await fn(...args)); } catch (e) { return fail(e); }
  };
}

function state() {
  const { data, configPath, appDirWritable } = cfg.load(APP_DIR);
  const root = cfg.resolveArchiveRoot(APP_DIR, data);
  return {
    appDir: APP_DIR,
    archiveRoot: root,
    isDefaultRoot: !data.archiveRoot,
    configPath, appDirWritable,
    os: process.platform,
    osLabel: paths.platformLabel(process.platform),
    electron: process.versions.electron,
    injections: data.injections || {},
    theme: data.theme || 'classic',
    languagePref: ['auto', 'zh', 'en'].includes(data.language) ? data.language
      : (locale.normalize(data.language) === 'zh' ? 'zh' : (locale.normalize(data.language) === 'en' ? 'en' : 'auto')),
    language: locale.resolve(data.language),
    systemLanguage: locale.systemLanguage(),
    archive: archive.scan(root)
  };
}

// 自绘标题栏的窗口控制
ipcMain.handle('win-minimize', wrap(() => { if (win) win.minimize(); return true; }));
ipcMain.handle('win-maximize', wrap(() => {
  if (!win) return false;
  if (win.isMaximized()) win.unmaximize(); else win.maximize();
  return win.isMaximized();
}));
ipcMain.handle('win-close', wrap(() => { if (win) win.close(); return true; }));
ipcMain.handle('win-is-maximized', wrap(() => !!(win && win.isMaximized())));

ipcMain.handle('set-theme', wrap((theme) => {
  const { data } = cfg.load(APP_DIR);
  data.theme = theme || 'classic';
  cfg.save(APP_DIR, data);
  return data.theme;
}));

ipcMain.handle('set-language', wrap((pref) => {
  const { data } = cfg.load(APP_DIR);
  data.language = ['auto', 'zh', 'en'].includes(pref) ? pref : 'auto';
  cfg.save(APP_DIR, data);
  return { pref: data.language, language: locale.resolve(data.language), system: locale.systemLanguage() };
}));

ipcMain.handle('state', wrap(() => state()));

ipcMain.handle('platforms', wrap((projectPath) => platforms.listStatus(projectPath)));

ipcMain.handle('set-root', wrap((root) => {
  if (!root) throw new Error('路径不能为空');
  const { data } = cfg.load(APP_DIR);
  data.archiveRoot = path.resolve(root);
  cfg.save(APP_DIR, data);
  archive.initArchive(data.archiveRoot);
  return state();
}));

ipcMain.handle('reset-root', wrap(() => {
  const { data } = cfg.load(APP_DIR);
  data.archiveRoot = null;
  cfg.save(APP_DIR, data);
  return state();
}));

ipcMain.handle('pick-dir', wrap(async () => {
  if (!win) return null;
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
  return r.canceled ? null : r.filePaths[0];
}));

ipcMain.handle('preview', wrap((platformId, root) => render(platformId, root)));

// 全局搜索：扫描所有盘符/用户目录/AppData/工作区历史，发现各平台真实安装位置
ipcMain.handle('discover', wrap(() => {
  const found = discovery.discoverAll();
  // 为每个发现位置生成具体注入目标，并标注是否已注入
  const { data } = cfg.load(APP_DIR);
  const injected = new Set();
  for (const list of Object.values(data.injections || {})) {
    for (const r of list) injected.add(r.id);
  }
  const enriched = {};
  for (const [pid, hits] of Object.entries(found.platforms)) {
    enriched[pid] = hits.map(hit => {
      const ts = targets.targetsFor(hit);
      return Object.assign({}, hit, {
        targets: ts.map(t => Object.assign({}, t, { injected: injected.has(`${pid}|${t.mode}|${t.target}|${hit.source}`) }))
      });
    });
  }
  return {
    platforms: enriched,
    drives: found.drives,
    homes: found.homes,
    candidateCount: found.candidates.length
  };
}));

// 注入到指定目标（新）
ipcMain.handle('inject-at', wrap((spec) => {
  const { data } = cfg.load(APP_DIR);
  const root = cfg.resolveArchiveRoot(APP_DIR, data);
  const rec = injector.injectAt(Object.assign({}, spec, { archiveRoot: root }));
  data.injections[rec.platformId] = data.injections[rec.platformId] || [];
  data.injections[rec.platformId] = data.injections[rec.platformId].filter(x => x.id !== rec.id);
  data.injections[rec.platformId].push(rec);
  cfg.save(APP_DIR, data);
  return { record: rec, injections: data.injections };
}));

// 按记录 id 移除（新）
ipcMain.handle('remove-by-id', wrap((platformId, id) => {
  const { data } = cfg.load(APP_DIR);
  const list = data.injections[platformId] || [];
  const idx = list.findIndex(x => x.id === id);
  if (idx === -1) return { injections: data.injections, removed: false };
  injector.removeAt(list[idx]);
  list.splice(idx, 1);
  data.injections[platformId] = list;
  cfg.save(APP_DIR, data);
  return { injections: data.injections, removed: true };
}));

// 批量注入
ipcMain.handle('inject-batch', wrap((specs) => {
  const { data } = cfg.load(APP_DIR);
  const root = cfg.resolveArchiveRoot(APP_DIR, data);
  const done = [], errors = [];
  for (const spec of specs || []) {
    try {
      const rec = injector.injectAt(Object.assign({}, spec, { archiveRoot: root }));
      data.injections[rec.platformId] = data.injections[rec.platformId] || [];
      data.injections[rec.platformId] = data.injections[rec.platformId].filter(x => x.id !== rec.id);
      data.injections[rec.platformId].push(rec);
      done.push(rec);
    } catch (e) { errors.push({ spec, error: e.message }); }
  }
  cfg.save(APP_DIR, data);
  return { done, errors, injections: data.injections };
}));

ipcMain.handle('inject', wrap((platformId, scope, projectPath) => {
  const { data } = cfg.load(APP_DIR);
  const root = cfg.resolveArchiveRoot(APP_DIR, data);
  const rec = injector.inject(platformId, scope, projectPath, root, APP_DIR);
  data.injections[platformId] = data.injections[platformId] || [];
  data.injections[platformId] = data.injections[platformId].filter(x => !(x.scope === scope && x.projectPath === (rec.projectPath || null)));
  data.injections[platformId].push(rec);
  cfg.save(APP_DIR, data);
  return { record: rec, injections: data.injections };
}));

ipcMain.handle('remove-injection', wrap((platformId, scope, projectPath) => {
  const { data } = cfg.load(APP_DIR);
  const list = data.injections[platformId] || [];
  const targetKey = projectPath || null;
  const idx = list.findIndex(x => x.scope === scope && x.projectPath === targetKey);
  if (idx === -1) return { injections: data.injections, removed: false };
  injector.remove(list[idx]);
  list.splice(idx, 1);
  data.injections[platformId] = list;
  cfg.save(APP_DIR, data);
  return { injections: data.injections, removed: true };
}));

ipcMain.handle('scan', wrap(() => {
  const { data } = cfg.load(APP_DIR);
  return archive.scan(cfg.resolveArchiveRoot(APP_DIR, data));
}));

ipcMain.handle('read-file', wrap((rel) => {
  const { data } = cfg.load(APP_DIR);
  return archive.readFile(cfg.resolveArchiveRoot(APP_DIR, data), rel);
}));

ipcMain.handle('reveal', wrap((rel) => {
  const { data } = cfg.load(APP_DIR);
  const p = archive.reveal(cfg.resolveArchiveRoot(APP_DIR, data), rel);
  shell.showItemInFolder(p);
  return p;
}));

// 点击书籍直接打开：文件夹→资源管理器/Finder，文件→系统默认程序
// 注意：shell.openPath/openExternal 在新版 Electron 返回 Promise，必须 await，
// 否则把 Promise 塞进返回值会导致 IPC 结构化克隆失败 "An object could not be cloned"。
ipcMain.handle('open-item', wrap(async (rel) => {
  const { data } = cfg.load(APP_DIR);
  const p = archive.reveal(cfg.resolveArchiveRoot(APP_DIR, data), rel);
  const err = await shell.openPath(p);
  return { path: p, error: err || '' };
}));

ipcMain.handle('open-root', wrap(async () => {
  const { data } = cfg.load(APP_DIR);
  await shell.openPath(cfg.resolveArchiveRoot(APP_DIR, data));
  return true;
}));

ipcMain.handle('open-external', wrap(async (url) => { await shell.openExternal(url); return true; }));

// ---------- 封面 / 图书馆 ----------
ipcMain.handle('cover-generate', wrap(async (rel, opts) => {
  const { data } = cfg.load(APP_DIR);
  const root = cfg.resolveArchiveRoot(APP_DIR, data);
  const merged = Object.assign({}, opts || {});
  if (merged.mode === 'dreamlite' && !merged.dreamlite) merged.dreamlite = (data.cover && data.cover.dreamlite) || {};
  if (!merged.python && data.cover && data.cover.python) merged.python = data.cover.python;
  const r = await covers.generate(root, rel, merged);
  return { result: r, cover: archive.coverPath(root, rel) };
}));

ipcMain.handle('cover-batch', wrap(async (items, opts) => {
  const { data } = cfg.load(APP_DIR);
  const root = cfg.resolveArchiveRoot(APP_DIR, data);
  const merged = Object.assign({}, opts || {});
  if (merged.mode === 'dreamlite' && !merged.dreamlite) merged.dreamlite = (data.cover && data.cover.dreamlite) || {};
  const done = [], errors = [];
  for (const it of items || []) {
    try {
      await covers.generate(root, it.rel, Object.assign({}, merged, {
        title: it.title, kind: it.kind, date: it.mtime ? it.mtime.slice(0, 10) : ''
      }));
      done.push(it.rel);
    } catch (e) { errors.push({ rel: it.rel, error: e.message }); }
  }
  return { done, errors, scan: archive.scan(root) };
}));

// 一键生成封面：递归覆盖整个资料库所有层级（含项目内子文件）
ipcMain.handle('cover-all', wrap(async (opts) => {
  const { data } = cfg.load(APP_DIR);
  const root = cfg.resolveArchiveRoot(APP_DIR, data);
  const merged = Object.assign({}, opts || {});
  if (merged.mode === 'dreamlite' && !merged.dreamlite) merged.dreamlite = (data.cover && data.cover.dreamlite) || {};
  const targets = archive.allCoverTargets(root, { onlyMissing: merged.onlyMissing !== false });
  const done = [], errors = [];
  for (const it of targets) {
    try {
      await covers.generate(root, it.rel, Object.assign({}, merged, {
        title: it.title || it.name, kind: it.kind, date: it.mtime ? it.mtime.slice(0, 10) : ''
      }));
      done.push(it.rel);
    } catch (e) { errors.push({ rel: it.rel, error: e.message }); }
  }
  return { done, errors, total: targets.length };
}));

ipcMain.handle('cover-env', wrap(() => {
  const { data } = cfg.load(APP_DIR);
  return covers.checkEnv((data.cover && data.cover.dreamlite) || {});
}));

ipcMain.handle('cover-config', wrap(() => cfg.load(APP_DIR).data.cover || {}));

ipcMain.handle('cover-config-save', wrap((cover) => {
  const { data } = cfg.load(APP_DIR);
  const cur = data.cover || {};
  data.cover = Object.assign({}, cur, cover, {
    dreamlite: Object.assign({}, cur.dreamlite || {}, (cover && cover.dreamlite) || {})
  });
  cfg.save(APP_DIR, data);
  return data.cover;
}));

ipcMain.handle('cover-path', wrap((rel) => {
  const { data } = cfg.load(APP_DIR);
  const root = cfg.resolveArchiveRoot(APP_DIR, data);
  return archive.coverPath(root, rel);
}));

// 下钻浏览归档目录
ipcMain.handle('browse', wrap((rel) => {
  const { data } = cfg.load(APP_DIR);
  return archive.browse(cfg.resolveArchiveRoot(APP_DIR, data), rel);
}));

// ---------- Markdown 编辑器 ----------
ipcMain.handle('save-file', wrap((rel, content) => {
  const { data } = cfg.load(APP_DIR);
  return archive.writeFile(cfg.resolveArchiveRoot(APP_DIR, data), rel, content);
}));

ipcMain.handle('list-dir', wrap((rel) => {
  const { data } = cfg.load(APP_DIR);
  return archive.listDir(cfg.resolveArchiveRoot(APP_DIR, data), rel);
}));

ipcMain.handle('create-doc', wrap((folderRel, name) => {
  const { data } = cfg.load(APP_DIR);
  return archive.createDoc(cfg.resolveArchiveRoot(APP_DIR, data), folderRel, name);
}));

ipcMain.handle('rename-file', wrap((rel, newName) => {
  const { data } = cfg.load(APP_DIR);
  const newRel = archive.renameFile(cfg.resolveArchiveRoot(APP_DIR, data), rel, newName);
  return { rel: newRel, scan: archive.scan(cfg.resolveArchiveRoot(APP_DIR, data)) };
}));

// ---------- 导入长期记忆（多平台，只追加不覆盖）----------
ipcMain.handle('memory-sources', wrap(() => {
  const { data } = cfg.load(APP_DIR);
  return memoryImport.discoverSources(cfg.resolveArchiveRoot(APP_DIR, data));
}));

ipcMain.handle('memory-import', wrap((ids) => {
  const { data } = cfg.load(APP_DIR);
  return memoryImport.importMemories(ids, cfg.resolveArchiveRoot(APP_DIR, data));
}));

// ---------- 全文搜索 ----------
ipcMain.handle('search', wrap((query, opts) => {
  const { data } = cfg.load(APP_DIR);
  return searchCore.search(cfg.resolveArchiveRoot(APP_DIR, data), query, opts);
}));

// ---------- 时间线 ----------
ipcMain.handle('timeline', wrap((opts) => {
  const { data } = cfg.load(APP_DIR);
  return timelineCore.timeline(cfg.resolveArchiveRoot(APP_DIR, data), opts);
}));

ipcMain.handle('timeline-map', wrap((opts) => {
  const { data } = cfg.load(APP_DIR);
  return timelineCore.map(cfg.resolveArchiveRoot(APP_DIR, data), opts);
}));

// ---------- 摘要 / 标签 / 双链 ----------
ipcMain.handle('analyze-doc', wrap((rel) => {
  const { data } = cfg.load(APP_DIR);
  const root = cfg.resolveArchiveRoot(APP_DIR, data);
  const abs = archive.reveal(root, rel);
  return summarize.analyzeFile(abs) || { summary: '', tags: [], links: [] };
}));

ipcMain.handle('analyze-all', wrap((limit) => {
  const { data } = cfg.load(APP_DIR);
  const root = cfg.resolveArchiveRoot(APP_DIR, data);
  const targets = archive.allCoverTargets(root).filter(t => !t.isDir && /\.(md|txt)$/i.test(t.name));
  const list = typeof limit === 'number' && limit > 0 ? targets.slice(0, limit) : targets;
  const out = [];
  for (const t of list) {
    const abs = archive.reveal(root, t.rel);
    const a = summarize.analyzeFile(abs);
    if (a) out.push(Object.assign({ rel: t.rel, name: t.name, mtime: t.mtime || '' }, a));
  }
  return { count: out.length, docs: out };
}));

// ---------- 记忆冲突检测 ----------
ipcMain.handle('memory-conflicts', wrap(() => {
  const { data } = cfg.load(APP_DIR);
  return conflict.detect(cfg.resolveArchiveRoot(APP_DIR, data));
}));

// ---------- Git 同步 ----------
ipcMain.handle('git-status', wrap(() => {
  const { data } = cfg.load(APP_DIR);
  return gitsync.status(cfg.resolveArchiveRoot(APP_DIR, data));
}));
ipcMain.handle('git-init', wrap(() => {
  const { data } = cfg.load(APP_DIR);
  return gitsync.init(cfg.resolveArchiveRoot(APP_DIR, data));
}));
ipcMain.handle('git-commit', wrap((message) => {
  const { data } = cfg.load(APP_DIR);
  return gitsync.commit(cfg.resolveArchiveRoot(APP_DIR, data), message);
}));
ipcMain.handle('git-remote', wrap((url) => {
  const { data } = cfg.load(APP_DIR);
  return gitsync.addRemote(cfg.resolveArchiveRoot(APP_DIR, data), url);
}));
ipcMain.handle('git-pull', wrap(() => {
  const { data } = cfg.load(APP_DIR);
  return gitsync.pull(cfg.resolveArchiveRoot(APP_DIR, data));
}));
ipcMain.handle('git-push', wrap(() => {
  const { data } = cfg.load(APP_DIR);
  return gitsync.push(cfg.resolveArchiveRoot(APP_DIR, data));
}));
ipcMain.handle('git-sync', wrap((message) => {
  const { data } = cfg.load(APP_DIR);
  return gitsync.sync(cfg.resolveArchiveRoot(APP_DIR, data), message);
}));

// ---------- CLI 模式：在软件内以 Node 子进程运行内置 av 命令 ----------
// 用 process.execPath（Electron 主程序）配合 ELECTRON_RUN_AS_NODE=1 当作 node 用，
// 这样绿色版无需用户另外安装 Node。
function parseCliArgs(line) {
  const out = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(String(line || ''))) !== null) out.push(m[1] !== undefined ? m[1] : (m[2] !== undefined ? m[2] : m[3]));
  return out;
}

function runCli(line, input) {
  return new Promise((resolve) => {
    const { data } = cfg.load(APP_DIR);
    const root = cfg.resolveArchiveRoot(APP_DIR, data);
    const cliScript = path.join(__dirname, 'cli', 'av.js');
    const args = parseCliArgs(line);
    if (!args.length) { resolve({ code: 0, out: '', err: '' }); return; }
    const env = Object.assign({}, process.env, {
      ELECTRON_RUN_AS_NODE: '1',
      AGENTVAULT_ROOT: root,
      NO_COLOR: '1',
      FORCE_COLOR: '0'
    });
    const child = execFile(process.execPath, [cliScript].concat(args), {
      cwd: path.dirname(cliScript),
      env,
      windowsHide: true,
      timeout: 60000,
      maxBuffer: 1024 * 1024
    }, (err, stdout, stderr) => {
      resolve({
        code: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
        out: String(stdout || '').slice(-200000),
        err: String(stderr || '').slice(-200000),
        killed: !!(err && err.killed)
      });
    });
    // note/memory 等可从 stdin 读取内容
    if (input != null && input !== '' && child.stdin) {
      try { child.stdin.write(String(input)); child.stdin.end(); } catch {}
    }
  });
}

ipcMain.handle('cli-exec', wrap(async (line, input) => {
  return await runCli(line, input);
}));

ipcMain.handle('cli-info', wrap(() => {
  const { data } = cfg.load(APP_DIR);
  return {
    root: cfg.resolveArchiveRoot(APP_DIR, data),
    version: app.getVersion(),
    commands: ['help', 'status', 'list', 'search <关键词>', 'add <项目> <文件>', 'note <项目> <文件名>', 'memory <内容>', 'read <相对路径>', 'summary <相对路径>', 'timeline [--days N]']
  };
}));
