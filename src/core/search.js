'use strict';
/*
 * 全文搜索：递归扫描归档根下所有文本文件，按关键词/正则匹配行，返回带命中位置的片段。
 * 只读取纯文本（md/txt/jsonl/json/csv/yaml 等），跳过二进制与封面目录，单个文件设大小上限。
 */
const fs = require('fs');
const path = require('path');

const TEXT_EXT = /\.(md|markdown|txt|jsonl|json|csv|tsv|ya?ml|log|html?|css|js|ts|py|sh|bat|ps1|xml|ini|conf)$/i;
const MAX_FILE = 2 * 1024 * 1024;   // 单文件上限 2MB
const MAX_HITS = 500;               // 最多返回命中条数
const MAX_LINE = 400;               // 单行片段截断

function walk(root, dir, out, depth) {
  if (depth > 10) return;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) { walk(root, abs, out, depth + 1); continue; }
    if (!e.isFile() || !TEXT_EXT.test(e.name)) continue;
    let size = 0;
    try { size = fs.statSync(abs).size; } catch { continue; }
    if (size > MAX_FILE || size === 0) continue;
    out.push(abs);
  }
}

function makeMatcher(query, regexMode, caseSensitive) {
  if (regexMode) {
    let re;
    try { re = new RegExp(query, caseSensitive ? '' : 'i'); }
    catch (e) { throw new Error('正则无效：' + e.message); }
    return { test: (s) => { re.lastIndex = 0; return re.test(s); }, positions: (s) => {
      const r = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
      const pos = []; let m, guard = 0;
      while ((m = r.exec(s)) && guard++ < 20) { pos.push([m.index, m.index + Math.max(1, m[0].length)]); if (m[0].length === 0) r.lastIndex++; }
      return pos;
    }};
  }
  const q = caseSensitive ? String(query) : String(query).toLowerCase();
  const norm = (s) => caseSensitive ? s : s.toLowerCase();
  return {
    test: (s) => norm(s).includes(q),
    positions: (s) => {
      const hay = norm(s); const pos = []; let i = 0, guard = 0;
      while ((i = hay.indexOf(q, i)) !== -1 && guard++ < 20) { pos.push([i, i + q.length]); i += q.length; }
      return pos;
    }
  };
}

// 在主串里找出所有命中片段，用于高亮；返回 [{text, hit}] 数组
function segments(line, positions) {
  const spans = (positions || []).slice().sort((a, b) => a[0] - b[0]);
  const out = []; let cursor = 0;
  for (const [s, e] of spans) {
    if (s < cursor) continue;
    if (s > cursor) out.push({ text: line.slice(cursor, s), hit: false });
    out.push({ text: line.slice(s, e), hit: true });
    cursor = e;
  }
  if (cursor < line.length) out.push({ text: line.slice(cursor), hit: false });
  return out;
}

function search(root, query, opts) {
  const o = opts || {};
  const q = String(query || '').trim();
  if (!q) return { query: q, count: 0, files: 0, hits: [] };
  const matcher = makeMatcher(q, !!o.regex, !!o.caseSensitive);
  const files = [];
  walk(root, root, files, 0);
  const hits = [];
  let scanned = 0;
  for (const abs of files) {
    if (hits.length >= MAX_HITS) break;
    let text;
    try { text = fs.readFileSync(abs, 'utf8'); } catch { continue; }
    if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
    scanned++;
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line || !matcher.test(line)) continue;
      const display = line.length > MAX_LINE ? line.slice(0, MAX_LINE) + '…' : line;
      hits.push({
        rel: path.relative(root, abs).split(path.sep).join('/'),
        name: path.basename(abs),
        line: i + 1,
        text: display.trimEnd(),
        segs: segments(display, matcher.positions(display)),
        mtime: (() => { try { return fs.statSync(abs).mtime.toISOString(); } catch { return null; } })()
      });
      if (hits.length >= MAX_HITS) break;
    }
  }
  return { query: q, regex: !!o.regex, caseSensitive: !!o.caseSensitive, count: hits.length, files: scanned, hits };
}

module.exports = { search, segments };
