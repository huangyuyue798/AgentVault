'use strict';
/*
 * AgentVault CLI — 命令行访问资料库，适合脚本/CI/终端快速操作。
 *
 * 用法：
 *   av status                          显示归档根与统计
 *   av list                            列出项目与记忆
 *   av search <关键词> [--regex]       全文搜索
 *   av add <项目名> <文件> [新文件名]   归档一个本地文件
 *   av note <项目名> <文件名>          从 stdin 读取内容归档
 *   av memory <内容>                   追加一条长期记忆
 *   av read <相对路径>                 读取文档
 *   av summary <相对路径>              摘要 + 标签 + 双链
 *   av timeline [--days N]             产出时间线
 *
 * 归档根：环境变量 AGENTVAULT_ROOT > --root <路径> > 软件配置 > 默认资料库
 */
const fs = require('fs');
const path = require('path');
const toolRoot = require('../core/tool-root');
const archive = require('../core/archive');
const searchCore = require('../core/search');
const timelineCore = require('../core/timeline');
const summarize = require('../core/summarize');
const memoryImport = require('../core/memory-import');

function resolveRoot(argv) {
  return toolRoot.resolveToolRoot(argv, process.env, __dirname).root;
}

const C = {
  reset: '\x1b[0m', bold: '\x1b[1m', dim: '\x1b[2m',
  blue: '\x1b[34m', green: '\x1b[32m', yellow: '\x1b[33m', red: '\x1b[31m', cyan: '\x1b[36m'
};
const color = (s, c) => `${c}${s}${C.reset}`;

function uniquePath(target) {
  if (!fs.existsSync(target)) return target;
  const ext = path.extname(target), stem = target.slice(0, -ext.length || undefined);
  let i = 1, p;
  do { p = stem + '-' + i++ + ext; } while (fs.existsSync(p));
  return p;
}

const argv = process.argv.slice(2);
const rawRoot = argv.slice();
const ROOT = resolveRoot(rawRoot);
// 去掉全局参数
const args = argv.filter((x, i) => {
  if (x === '--root') return false;
  if (i > 0 && argv[i - 1] === '--root') return false;
  return true;
});
const cmd = (args[0] || 'help').toLowerCase();
archive.initArchive(ROOT);

function help() {
  console.log(`${color('AgentVault CLI', C.bold)} — 多平台 Agent 资料库命令行工具\n`);
  console.log('用法:');
  console.log('  av status                       显示归档根与统计');
  console.log('  av list                         列出项目与记忆');
  console.log('  av search <关键词> [--regex]    全文搜索');
  console.log('  av add <项目名> <文件> [新名]   归档本地文件');
  console.log('  av note <项目名> <文件名>       从 stdin 读取内容归档');
  console.log('  av memory <内容>                追加长期记忆');
  console.log('  av read <相对路径>              读取文档');
  console.log('  av summary <相对路径>           摘要/标签/双链');
  console.log('  av timeline [--days N]          产出时间线');
  console.log('\n全局选项:');
  console.log('  --root <路径>                   指定归档根目录');
  console.log('\n环境变量 AGENTVAULT_ROOT 可永久指定归档根。');
}

function cmdStatus() {
  const s = archive.scan(ROOT);
  console.log(color('归档根目录: ', C.dim) + ROOT);
  console.log(color('馆藏: ', C.dim) + s.count + ' 册  ' + color('产物 ', C.cyan) + s.artifactCount + '  ' + color('记忆 ', C.green) + s.memoryCount);
}

function cmdList() {
  const s = archive.scan(ROOT);
  if (!s.count) { console.log('书架是空的。'); return; }
  for (const b of s.books) {
    const tag = b.kind === 'memory' ? color('记忆', C.green) : color('项目', C.blue);
    const cnt = b.type === 'folder' ? color(` ${b.fileCount} 件`, C.dim) : '';
    console.log(`  [${tag}] ${b.title}${cnt}  ${C.dim}${b.rel}${C.reset}`);
  }
}

function cmdSearch(q) {
  if (!q) { console.error(color('用法: av search <关键词> [--regex]', C.red)); process.exit(1); }
  const r = searchCore.search(ROOT, q, { regex: args.includes('--regex') });
  if (!r.count) { console.log(`未找到「${q}」（扫描 ${r.files} 个文件）`); return; }
  console.log(color(`找到 ${r.count} 处匹配（扫描 ${r.files} 个文件）:`, C.bold));
  for (const h of r.hits) {
    const marked = h.segs.map(x => x.hit ? color(x.text, C.yellow) : x.text).join('');
    console.log(`  ${color(h.rel + ':' + h.line, C.cyan)}  ${marked.slice(0, 160)}`);
  }
}

function safeName(s) {
  const n = String(s || '').trim().split(/[\\/]/).pop().replace(/[\\/:*?"<>|]/g, '_').replace(/^\.+/, '').trim();
  return (!n || /^\.+$/.test(n)) ? '' : n.slice(0, 120);
}

function cmdAdd(project, file, newName) {
  if (!project || !file) { console.error(color('用法: av add <项目名> <文件> [新文件名]', C.red)); process.exit(1); }
  if (!fs.existsSync(file)) { console.error(color('文件不存在: ' + file, C.red)); process.exit(1); }
  const proj = safeName(project);
  const name = safeName(newName || file);
  if (!proj || !name) { console.error(color('项目名或文件名无效', C.red)); process.exit(1); }
  const dir = path.join(ROOT, proj);
  fs.mkdirSync(dir, { recursive: true });
  const target = uniquePath(path.join(dir, name));
  fs.copyFileSync(file, target);
  console.log(color('已归档: ', C.green) + path.relative(ROOT, target));
}

function cmdNote(project, name) {
  if (!project || !name) { console.error(color('用法: av note <项目名> <文件名>（内容从 stdin 读取）', C.red)); process.exit(1); }
  let text = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', c => text += c);
  process.stdin.on('end', () => {
    const proj = safeName(project);
    let fname = safeName(name);
    if (!proj || !fname) { console.error(color('项目名或文件名无效', C.red)); return; }
    const dir = path.join(ROOT, proj);
    fs.mkdirSync(dir, { recursive: true });
    if (!/\.md$/i.test(fname)) fname += '.md';
    const target = uniquePath(path.join(dir, fname));
    fs.writeFileSync(target, text, 'utf8');
    console.log(color('已归档: ', C.green) + path.relative(ROOT, target));
  });
}

function cmdMemory(content) {
  if (!content) { console.error(color('用法: av memory <内容>', C.red)); process.exit(1); }
  const mem = path.join(ROOT, 'MEMORY.md');
  archive.initArchive(ROOT);
  let text = '';
  try { text = fs.readFileSync(mem, 'utf8'); } catch {}
  const norm = memoryImport.normalizeLine(content);
  if (norm.length >= 4 && text.split(/\r?\n/).map(memoryImport.normalizeLine).includes(norm)) {
    console.log(color('已存在，跳过（未重复写入）', C.yellow)); return;
  }
  const line = /^[-*+]/.test(content.trim()) ? content.trim() : '- ' + new Date().toISOString().slice(0, 10) + ': ' + content.trim();
  fs.writeFileSync(mem, text.replace(/\s*$/, '') + '\n' + line + '\n', 'utf8');
  console.log(color('已追加: ', C.green) + line);
}

function cmdRead(rel) {
  if (!rel) { console.error(color('用法: av read <相对路径>', C.red)); process.exit(1); }
  try {
    const r = archive.readFile(ROOT, rel);
    if (r.tooLarge) { console.error('文件过大（>1MB）'); process.exit(1); }
    process.stdout.write(r.content);
  } catch (e) { console.error(color(e.message, C.red)); process.exit(1); }
}

function cmdSummary(rel) {
  if (!rel) { console.error(color('用法: av summary <相对路径>', C.red)); process.exit(1); }
  const r = summarize.analyzeFile(archive.reveal(ROOT, rel));
  if (!r) { console.error('无法解析该文档'); process.exit(1); }
  console.log(color('摘要: ', C.bold) + (r.summary || '(无)'));
  console.log(color('标签: ', C.bold) + (r.tags.length ? r.tags.map(t => '#' + t).join(' ') : '(无)'));
  console.log(color('双链: ', C.bold) + (r.links.length ? r.links.map(l => '[[' + l + ']]').join(' ') : '(无)'));
}

function cmdTimeline() {
  const di = args.indexOf('--days');
  const limit = di >= 0 && args[di + 1] ? parseInt(args[di + 1], 10) : 30;
  const d = timelineCore.timeline(ROOT, { limit });
  console.log(color(`共 ${d.totalFiles} 文件 · ${d.totalDays} 天有产出 · ${d.projects} 个项目`, C.bold));
  for (const day of d.days) {
    console.log(`\n${color(day.date, C.cyan)}  ${C.dim}${day.count} 项${C.reset}`);
    for (const it of day.items) console.log(`   ${it.mtime.slice(11, 16)}  ${it.rel}`);
  }
}

switch (cmd) {
  case 'help': case '-h': case '--help': help(); break;
  case 'status': cmdStatus(); break;
  case 'list': case 'ls': cmdList(); break;
  case 'search': case 'find': cmdSearch(args[1]); break;
  case 'add': cmdAdd(args[1], args[2], args[3]); break;
  case 'note': cmdNote(args[1], args[2]); break;
  case 'memory': case 'mem': cmdMemory(args.slice(1).join(' ')); break;
  case 'read': case 'cat': cmdRead(args[1]); break;
  case 'summary': cmdSummary(args[1]); break;
  case 'timeline': case 'tl': cmdTimeline(); break;
  default:
    console.error(color('未知命令: ' + cmd + '（用 av help 查看用法）', C.red));
    process.exit(1);
}
