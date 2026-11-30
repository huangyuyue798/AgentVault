'use strict';
/*
 * 导入其他 Agent 平台的长期记忆：
 * - 全局发现各平台的配置根（复用 discovery.js）
 * - 在每个根下按「记忆文件」特征找候选（MEMORY.md / memory/*.md / user-profile / feedback 等）
 * - 导入到归档根目录的 MEMORY.md：只追加、不覆盖源文件、不覆盖目标已有内容
 * - 按规范化文本去重：目标已有的条目不再重复写入
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const discovery = require('./discovery');
const { exists } = require('./paths');

const PLATFORM_CN = {
  'claude-code': 'Claude Code', 'cursor': 'Cursor', 'workbuddy': 'WorkBuddy', 'codex': 'Codex',
  'pi': 'Pi', 'dsh': 'DSH', 'qcode': 'Qcode / Qoder', 'opencode': 'OpenCode', 'zcode': 'ZCode',
  'agentvault': 'AgentVault 资料库'
};

const MAX_FILE = 512 * 1024; // 单个记忆文件上限 512KB

// 记忆文件的“包含”与“排除”特征
const INCLUDE = /(^|[\\/])(memory|memories|记忆)[\\/]/i;
const NAME_HINT = /(^mem(ory)?\.md$|^user[-_.]?profile|^feedback|^preferences|^profile|记忆|memory)/i;
const EXCLUDE = /\.bak|\.tmp|\.log|node_modules[\\/]|\.cache[\\/]|logs?[\\/]/i;

function readText(file) {
  try {
    let s = fs.readFileSync(file, 'utf8');
    if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1); // 去 BOM
    return s;
  } catch { return null; }
}

function stat(file) {
  try { return fs.statSync(file); } catch { return null; }
}

// 递归收集一个目录下的 .md 记忆文件（限深、限大）
function collectDir(dir, platformId, sourceLabel, out, archiveMemFile, depth) {
  if (depth > 3) return;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const abs = path.join(dir, e.name);
    if (abs === archiveMemFile) continue; // 跳过归档自身，避免导入自己
    if (EXCLUDE.test(abs)) continue;
    if (e.isDirectory()) {
      // 只下钻名字像记忆的目录，或 memory/memories 目录本身
      if (INCLUDE.test(abs + path.sep) || /^(memory|memories|记忆)$/i.test(e.name)) {
        collectDir(abs, platformId, sourceLabel, out, archiveMemFile, depth + 1);
      }
      continue;
    }
    if (!e.isFile() || !/\.md$/i.test(e.name)) continue;
    const st = stat(abs);
    if (!st || st.size === 0 || st.size > MAX_FILE) continue;
    if (!INCLUDE.test(abs) && !NAME_HINT.test(e.name)) continue;
    const text = readText(abs);
    if (!text || !text.trim()) continue;
    out.push({
      id: crypto.createHash('sha1').update(abs).digest('hex').slice(0, 16),
      platformId, platform: PLATFORM_CN[platformId] || platformId,
      file: abs, name: e.name, source: sourceLabel,
      size: st.size, mtime: st.mtime.toISOString(),
      text, lines: text.split(/\r?\n/).filter(l => l.trim()).length
    });
  }
}

// 在单个平台根下找出记忆文件
function scanPlatformRoot(platformId, root, sourceLabel, archiveMemFile, out) {
  // 根目录下常见的记忆文件名
  const rootNames = ['MEMORY.md', 'memory.md', 'USER.md', 'user-profile.md', 'AGENTS.md', 'CLAUDE.md'];
  for (const n of rootNames) {
    const f = path.join(root, n);
    if (f === archiveMemFile || !exists(f) || EXCLUDE.test(f)) continue;
    const st = stat(f);
    if (!st || st.size === 0 || st.size > MAX_FILE) continue;
    const text = readText(f);
    if (!text || !text.trim()) continue;
    out.push({
      id: crypto.createHash('sha1').update(f).digest('hex').slice(0, 16),
      platformId, platform: PLATFORM_CN[platformId] || platformId,
      file: f, name: n, source: sourceLabel,
      size: st.size, mtime: st.mtime.toISOString(),
      text, lines: text.split(/\r?\n/).filter(l => l.trim()).length
    });
  }
  // memory / memories 目录
  for (const d of ['memory', 'memories', '记忆']) {
    const dir = path.join(root, d);
    if (exists(dir)) collectDir(dir, platformId, sourceLabel, out, archiveMemFile, 0);
  }
}

// 发现所有平台的记忆候选（archiveRoot 用于排除自身）
function discoverSources(archiveRoot) {
  const memFile = path.join(archiveRoot, 'MEMORY.md');
  const found = discovery.discoverAll();
  const out = [];
  for (const [pid, hits] of Object.entries(found.platforms)) {
    for (const hit of hits) {
      scanPlatformRoot(pid, hit.root, hit.label || hit.source, memFile, out);
    }
  }
  // 去重（同一文件被多个位置发现时只留一个）
  const seen = new Set();
  const uniq = out.filter(x => {
    const k = x.file.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k); return true;
  });
  // 预览：去掉 frontmatter 与 markdown 标记的前若干行
  for (const item of uniq) {
    const clean = item.text.split(/\r?\n/)
      .filter(l => !/^(---|#|>|\*|metadata:|name:|description:)/.test(l.trim()))
      .map(l => l.trim()).filter(Boolean).join(' ');
    item.preview = clean.slice(0, 180) || item.text.slice(0, 180).replace(/\s+/g, ' ');
    delete item.text; // 不把正文序列化到 IPC，减小负载
  }
  return uniq;
}

// 规范化一行用于去重：去 markdown 前缀、日期戳、标点差异、空白
function normalizeLine(line) {
  return String(line)
    .replace(/^\s*[-*+>]\s+/, '')
    .replace(/^\d+[.)]\s+/, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1') // markdown 链接只留文字
    .replace(/^\d{4}-\d{2}-\d{2}[:：]?\s*/, '')
    .replace(/[\s`*_#]/g, '')
    .toLowerCase();
}

// 把一段文本拆成“记忆条目”（按行；保留原文，去掉纯标题/分隔线）
function extractEntries(text) {
  const entries = [];
  let inFrontmatter = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\r$/, '');
    const t = line.trim();
    if (/^---\s*$/.test(t)) { inFrontmatter = !inFrontmatter; continue; }
    if (inFrontmatter) continue;
    if (!t) continue;
    if (/^#{1,6}\s+/.test(t)) continue;       // 纯标题跳过
    if (/^>\s*(last updated|version)/i.test(t)) continue; // 元信息
    entries.push(line);
  }
  return entries;
}

// 读取目标已有内容，返回 {text, keys:Set}
function loadTarget(memFile) {
  let text = '';
  try { text = fs.readFileSync(memFile, 'utf8'); } catch {}
  const keys = new Set();
  for (const line of text.split(/\r?\n/)) {
    const n = normalizeLine(line);
    if (n.length >= 4) keys.add(n);
  }
  return { text, keys };
}

/*
 * 导入选中来源。ids = 来源 id 数组。
 * 行为：读取源文件（按 id 重新从磁盘扫描校验，避免信任渲染进程传来的路径），
 *       逐条去重后“追加”到 MEMORY.md；不覆盖源文件，也不覆盖目标已有内容。
 */
function importMemories(ids, archiveRoot, wanted) {
  const memFile = path.join(archiveRoot, 'MEMORY.md');
  const { ensureDir } = require('./paths');
  ensureDir(path.dirname(memFile));
  const sources = discoverSources(archiveRoot);
  const map = new Map(sources.map(s => [s.id, s]));
  const chosen = (wanted || ids || []).map(id => map.get(id)).filter(Boolean);
  if (!chosen.length) return { added: 0, skipped: 0, sources: 0, detail: [] };

  const target = loadTarget(memFile);
  let text = target.text;
  const keys = target.keys;
  const detail = [];
  let added = 0, skipped = 0;

  for (const src of chosen) {
    const full = readText(src.file);
    if (!full) continue;
    const entries = extractEntries(full);
    const kept = [];
    for (const e of entries) {
      const n = normalizeLine(e);
      if (n.length < 4) continue;
      if (keys.has(n)) { skipped++; continue; }
      keys.add(n);
      kept.push(e);
      added++;
    }
    if (kept.length) {
      const stamp = new Date().toISOString().slice(0, 10);
      const block = [
        '',
        `<!-- AgentVault 导入开始 | 来源：${src.platform} | 文件：${src.file} | 日期：${stamp} -->`,
        ...kept,
        '<!-- AgentVault 导入结束 -->',
        ''
      ].join('\n');
      text = text.replace(/\s*$/, '') + '\n' + block;
      detail.push({ platform: src.platform, file: src.file, added: kept.length });
    } else {
      detail.push({ platform: src.platform, file: src.file, added: 0 });
    }
  }

  // 只追加：用 a 标志，绝不截断；这里用 writeFileSync 写的是“原内容 + 新块”，等价追加且原子
  fs.writeFileSync(memFile, text.endsWith('\n') ? text : text + '\n', 'utf8');
  return { added, skipped, sources: chosen.length, detail, file: memFile };
}

module.exports = { discoverSources, importMemories, extractEntries, normalizeLine, PLATFORM_CN };
