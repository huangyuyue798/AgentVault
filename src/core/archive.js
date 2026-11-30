'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { ensureDir, safeJoin } = require('./paths');

const COVER_DIR = '.covers';
function coverDir(root) { return path.join(root, COVER_DIR); }
function coverHash(rel) { return crypto.createHash('sha1').update(rel).digest('hex').slice(0, 16); }
function coverPath(root, rel) { return path.join(coverDir(root), coverHash(rel) + '.png'); }
function hasCover(root, rel) { try { return fs.statSync(coverPath(root, rel)).size > 0; } catch { return false; } }

// 扁平结构：归档根下直接是「项目文件夹」+「MEMORY.md」，不再有 产物归档/ 与 长期记忆/ 两层
function initArchive(root) {
  ensureDir(root);
  const mem = path.join(root, 'MEMORY.md');
  if (!fs.existsSync(mem)) {
    fs.writeFileSync(mem, '# 长期记忆\n\n> 由各 Agent 平台通过 AgentVault skill 追加。\n', 'utf8');
  }
}

// 根目录的 MEMORY.md（以及根目录散落的 .md）算记忆；其余算产物
function isMemoryRel(rel) {
  const parts = rel.split(/[\\/]/);
  return parts.length === 1 && /\.md$/i.test(parts[0]);
}

// 递归统计项目文件夹内的文件
function collectFiles(dir, out, depth) {
  if (depth > 8) return;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) collectFiles(abs, out, depth + 1);
    else {
      let size = 0, mtime = null;
      try { const st = fs.statSync(abs); size = st.size; mtime = st.mtime.toISOString(); } catch {}
      out.push({ abs, size, mtime, name: e.name });
    }
  }
}

// 一个项目文件夹 = 一本书
function folderBook(root, abs) {
  const rel = path.relative(root, abs);
  const inner = [];
  collectFiles(abs, inner, 0);
  let size = 0, mtime = null;
  for (const f of inner) {
    size += f.size;
    if (f.mtime && (!mtime || f.mtime > mtime)) mtime = f.mtime;
  }
  if (!mtime) { try { mtime = fs.statSync(abs).mtime.toISOString(); } catch {} }
  return {
    rel, abs, kind: 'artifact', type: 'folder',
    title: path.basename(abs), fileCount: inner.length,
    size, mtime, hasCover: hasCover(root, rel),
    files: inner.map(f => ({ name: f.name, rel: path.relative(root, f.abs), size: f.size }))
  };
}

function fileBook(root, abs, kind) {
  const rel = path.relative(root, abs);
  let size = 0, mtime = null;
  try { const st = fs.statSync(abs); size = st.size; mtime = st.mtime.toISOString(); } catch {}
  return {
    rel, abs, kind, type: 'file', title: path.basename(abs),
    fileCount: 1, size, mtime, hasCover: hasCover(root, rel), files: []
  };
}

// 聚合扫描：根目录下每个文件夹 = 一个项目书；根目录 .md = 记忆书
function scan(root) {
  initArchive(root);
  const books = [];
  let entries = [];
  try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch {}
  for (const e of entries) {
    if (e.name.startsWith('.') || e.name === '_index.jsonl') continue;
    const abs = path.join(root, e.name);
    if (e.isDirectory()) books.push(folderBook(root, abs));
    else if (e.isFile() && /\.(md|txt)$/i.test(e.name)) books.push(fileBook(root, abs, 'memory'));
  }
  books.sort((a, b) => (b.mtime || '').localeCompare(a.mtime || ''));
  return {
    root,
    count: books.length,
    artifactCount: books.filter(x => x.kind === 'artifact').length,
    memoryCount: books.filter(x => x.kind === 'memory').length,
    books: books.slice(0, 500)
  };
}

function readFile(root, rel) {
  const abs = safeJoin(root, rel);
  let size = 0;
  try { size = fs.statSync(abs).size; } catch { throw new Error('文件不存在'); }
  if (size > 1024 * 1024) return { tooLarge: true, abs };
  return { content: fs.readFileSync(abs, 'utf8'), abs };
}

function reveal(root, rel) {
  return rel ? safeJoin(root, rel) : root;
}

// ---------- Markdown 编辑器写入能力 ----------
function writeFile(root, rel, content) {
  const abs = safeJoin(root, rel);
  ensureDir(path.dirname(abs));
  fs.writeFileSync(abs, content == null ? '' : String(content), 'utf8');
  return abs;
}

function listDir(root, rel) {
  const abs = rel ? safeJoin(root, rel) : root;
  const out = [];
  let entries;
  try { entries = fs.readdirSync(abs, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    out.push({ name: e.name, rel: path.relative(root, path.join(abs, e.name)), isDir: e.isDirectory() });
  }
  out.sort((a, b) => (a.isDir === b.isDir) ? a.name.localeCompare(b.name, 'zh-CN') : (a.isDir ? -1 : 1));
  return out;
}

// ---------- 下钻浏览：列出任意归档目录下的子项 ----------
function browse(root, rel) {
  const abs = rel ? safeJoin(root, rel) : root;
  const items = [];
  let entries;
  try { entries = fs.readdirSync(abs, { withFileTypes: true }); } catch { entries = []; }
  for (const e of entries) {
    if (e.name.startsWith('.') || e.name === '_index.jsonl') continue;
    const itemAbs = path.join(abs, e.name);
    const itemRel = path.relative(root, itemAbs);
    const isDir = e.isDirectory();
    let size = 0, mtime = null;
    try {
      const st = fs.statSync(itemAbs);
      size = isDir ? 0 : st.size;
      mtime = st.mtime.toISOString();
    } catch {}
    let fileCount = 0;
    if (isDir) {
      const inner = [];
      collectFiles(itemAbs, inner, 0);
      fileCount = inner.length;
      size = inner.reduce((a, f) => a + f.size, 0);
    }
    items.push({
      name: e.name, rel: itemRel, isDir,
      type: isDir ? 'folder' : 'file',
      kind: isMemoryRel(itemRel) ? 'memory' : 'artifact',
      size, mtime, fileCount,
      hasCover: hasCover(root, itemRel)
    });
  }
  items.sort((a, b) => (a.isDir === b.isDir) ? a.name.localeCompare(b.name, 'zh-CN') : (a.isDir ? -1 : 1));
  const crumbs = [{ name: '资料库', rel: '' }];
  if (rel) {
    const parts = rel.split(/[\\/]/).filter(Boolean);
    let acc = '';
    for (const p of parts) {
      acc = acc ? acc + path.sep + p : p;
      crumbs.push({ name: p, rel: acc });
    }
  }
  return { rel: rel || '', items, crumbs, count: items.length };
}

// ---------- 递归收集全库封面目标（一键生成封面用，覆盖所有层级）----------
function allCoverTargets(root, opts) {
  const onlyMissing = !!(opts && opts.onlyMissing);
  const out = [];
  function walk(dir, depth) {
    if (depth > 10) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      if (e.name === '_index.jsonl') continue;
      const abs = path.join(dir, e.name);
      const rel = path.relative(root, abs);
      const isDir = e.isDirectory();
      const kind = isMemoryRel(rel) ? 'memory' : 'artifact';
      // 先递归进子目录，再决定是否把本项加入目标；否则有封面的目录会被 continue 跳过而漏掉内部文件
      if (isDir) walk(abs, depth + 1);
      if (onlyMissing && hasCover(root, rel)) continue;
      let mtime = null;
      try { mtime = fs.statSync(abs).mtime.toISOString(); } catch {}
      out.push({ rel, name: e.name, title: path.basename(e.name, path.extname(e.name)), kind, mtime, isDir });
    }
  }
  walk(root, 0);
  return out;
}

// 新建 Markdown 文档；folderRel 为空则放到根目录的「手写笔记」项目下
function createDoc(root, folderRel, name) {
  let base = String(name || '').trim().replace(/[\\/:*?"<>|]/g, '_');
  if (!base) throw new Error('文件名不能为空');
  if (!/\.md$/i.test(base)) base += '.md';
  let dir = folderRel ? safeJoin(root, folderRel) : path.join(root, '手写笔记');
  ensureDir(dir);
  let target = path.join(dir, base);
  let i = 1;
  const stem = base.replace(/\.md$/i, '');
  while (fs.existsSync(target)) { target = path.join(dir, stem + '-' + i + '.md'); i++; }
  fs.writeFileSync(target, '# ' + stem + '\n\n', 'utf8');
  return path.relative(root, target);
}

// 重命名文件（同目录内，保留路径安全）。newName 只接受纯文件名，拒绝路径分隔符与越界。
function renameFile(root, rel, newName) {
  const abs = safeJoin(root, rel);
  if (!fs.existsSync(abs)) throw new Error('文件不存在');
  const name = String(newName || '').trim();
  if (!name) throw new Error('新文件名不能为空');
  if (/[\\/:*?"<>|]/.test(name) || name === '.' || name === '..') throw new Error('文件名含非法字符');
  const dest = path.join(path.dirname(abs), name);
  // 安全校验目标也在归档根内
  safeJoin(root, path.relative(root, dest));
  if (dest === abs) return path.relative(root, dest);
  if (fs.existsSync(dest)) throw new Error('同名文件已存在');
  fs.renameSync(abs, dest);
  return path.relative(root, dest);
}

module.exports = { initArchive, scan, browse, allCoverTargets, readFile, reveal, coverDir, coverHash, coverPath, hasCover, writeFile, listDir, createDoc, renameFile, isMemoryRel };
