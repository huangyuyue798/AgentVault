'use strict';
/*
 * AgentVault MCP Server（stdio，JSON-RPC 2.0，零依赖）
 * 让 AI Agent 通过标准 MCP 协议原生调用归档能力，而不是靠注入 skill 文本。
 *
 * 启动：node src/mcp/server.js
 * 归档根目录来源优先级：
 *   1) 环境变量 AGENTVAULT_ROOT
 *   2) 首个命令行参数 --root <path>
 *   3) 软件目录 agent-vault.config.json 中的 archiveRoot / 默认「资料库」
 *
 * 支持方法：initialize / notifications/initialized / ping / tools/list / tools/call
 */
const fs = require('fs');
const path = require('path');

const toolRoot = require('../core/tool-root');
const archive = require('../core/archive');
const searchCore = require('../core/search');
const summarize = require('../core/summarize');
const memoryImport = require('../core/memory-import');

const SELF_TEST = process.argv.includes('--self-test');
// self-test 一律在临时目录里跑，绝不触碰真实资料库
const ROOT = SELF_TEST
  ? fs.mkdtempSync(path.join(require('os').tmpdir(), 'av-mcp-selftest-'))
  : toolRoot.resolveToolRoot(process.argv, process.env, __dirname).root;

const TOOLS = [
  {
    name: 'archive_artifact',
    description: '把一份产物（文本或文件）归档到资料库的项目文件夹下。一个项目一个文件夹，多份产物放同一个项目里。',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: '项目名（作为文件夹名，如「多平台适配Agent资料库软件easyAgent开发」）' },
        filename: { type: 'string', description: '文件名，如 使用说明.md、源码.txt' },
        content: { type: 'string', description: '文件内容文本；若提供 sourcePath 则可省略' },
        sourcePath: { type: 'string', description: '可选：从本地已有文件复制（优先于 content）' },
        overwrite: { type: 'boolean', description: '是否允许覆盖同名文件，默认 false（自动加序号）' }
      },
      required: ['project', 'filename']
    }
  },
  {
    name: 'append_memory',
    description: '向资料库的长期记忆 MEMORY.md 追加一条记忆。内容去重，已存在则跳过；只追加不覆盖。',
    inputSchema: {
      type: 'object',
      properties: {
        content: { type: 'string', description: '要追加的记忆条目，如「- 2026-11-29: 用户偏好深色主题」' }
      },
      required: ['content']
    }
  },
  {
    name: 'search_library',
    description: '全文搜索资料库中所有文档的内容，返回命中的文件名、行号与片段。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '关键词或正则' },
        regex: { type: 'boolean', description: '是否按正则解析，默认 false' },
        limit: { type: 'integer', description: '最多返回条数，默认 30' }
      },
      required: ['query']
    }
  },
  {
    name: 'list_books',
    description: '列出资料库根目录的项目与记忆（书架首页内容）。',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'read_doc',
    description: '读取资料库中某个文档的内容。rel 为相对归档根的路径。',
    inputSchema: {
      type: 'object',
      properties: { rel: { type: 'string', description: '相对路径，如 项目名/说明.md 或 MEMORY.md' } },
      required: ['rel']
    }
  },
  {
    name: 'write_doc',
    description: '写入/新建资料库中的文档（相对归档根路径），自动创建目录。',
    inputSchema: {
      type: 'object',
      properties: {
        rel: { type: 'string', description: '相对路径' },
        content: { type: 'string', description: '文件内容' }
      },
      required: ['rel', 'content']
    }
  },
  {
    name: 'summarize_doc',
    description: '对资料库中的文档生成一句话摘要并提取标签与 [[双链]]。',
    inputSchema: {
      type: 'object',
      properties: { rel: { type: 'string', description: '相对路径' } },
      required: ['rel']
    }
  },
  {
    name: 'import_memories',
    description: '扫描本机各 Agent 平台的记忆文件，列出可导入来源（只用 tools/call 查询，不传 ids 不执行导入）。',
    inputSchema: { type: 'object', properties: {} }
  }
];

function textResult(obj, isError) {
  return { content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2) }], isError: !!isError };
}

// 把任意输入收敛为安全的单层文件/目录名
function sanitizeName(input) {
  let s = String(input || '').trim().split(/[\\/]/).pop();   // 只取最后一段
  s = s.replace(/[\\/:*?"<>|]/g, '_').replace(/^\.+/, '').trim(); // 去掉前导点，杜绝 ..
  if (!s || s === '.' || s === '..' || /^\.+$/.test(s)) return '';
  return s.slice(0, 120);
}

function uniquePath(target, overwrite) {
  if (overwrite || !fs.existsSync(target)) return target;
  const ext = path.extname(target), stem = target.slice(0, -ext.length || undefined);
  let i = 1, p;
  do { p = stem + '-' + i++ + ext; } while (fs.existsSync(p));
  return p;
}

function callTool(name, args) {
  const a = args || {};
  try {
    switch (name) {
      case 'archive_artifact': {
        if (!a.project || !a.filename) return textResult('缺少 project 或 filename', true);
        // 项目名/文件名必须归一化成单层目录名，禁止 .. 与路径分隔符
        const safeProj = sanitizeName(a.project);
        const safeFile = sanitizeName(a.filename);
        if (!safeProj || !safeFile) return textResult('项目名或文件名无效', true);
        const dir = path.join(ROOT, safeProj);
        fs.mkdirSync(dir, { recursive: true });
        const target = uniquePath(path.join(dir, safeFile), !!a.overwrite);
        if (a.sourcePath && fs.existsSync(a.sourcePath)) fs.copyFileSync(a.sourcePath, target);
        else fs.writeFileSync(target, a.content == null ? '' : String(a.content), 'utf8');
        return textResult({ ok: true, rel: path.relative(ROOT, target), abs: target, size: fs.statSync(target).size });
      }
      case 'append_memory': {
        if (!a.content) return textResult('缺少 content', true);
        const mem = path.join(ROOT, 'MEMORY.md');
        archive.initArchive(ROOT);
        let text = '';
        try { text = fs.readFileSync(mem, 'utf8'); } catch {}
        const norm = memoryImport.normalizeLine(a.content);
        const existing = text.split(/\r?\n/).map(memoryImport.normalizeLine);
        if (norm.length >= 4 && existing.includes(norm)) return textResult({ ok: true, skipped: true, reason: '内容已存在' });
        const stamp = new Date().toISOString().slice(0, 10);
        const line = /^[-*+]/.test(String(a.content).trim()) ? String(a.content).trim() : '- ' + stamp + ': ' + String(a.content).trim();
        fs.writeFileSync(mem, text.replace(/\s*$/, '') + '\n' + line + '\n', 'utf8');
        return textResult({ ok: true, added: true, line, file: mem });
      }
      case 'search_library': {
        const r = searchCore.search(ROOT, a.query || '', { regex: !!a.regex });
        const limit = Math.max(1, Math.min(200, a.limit || 30));
        return textResult({ query: r.query, total: r.count, hits: r.hits.slice(0, limit).map(h => ({ rel: h.rel, line: h.line, text: h.text })) });
      }
      case 'list_books': {
        const s = archive.scan(ROOT);
        return textResult({ root: ROOT, count: s.count, books: s.books.map(b => ({ rel: b.rel, title: b.title, kind: b.kind, type: b.type, fileCount: b.fileCount, mtime: b.mtime })) });
      }
      case 'read_doc': {
        if (!a.rel) return textResult('缺少 rel', true);
        const r = archive.readFile(ROOT, a.rel);
        if (r.tooLarge) return textResult('文件过大（>1MB），未读取', true);
        return textResult({ rel: a.rel, content: r.content });
      }
      case 'write_doc': {
        if (!a.rel || a.content == null) return textResult('缺少 rel 或 content', true);
        const abs = archive.writeFile(ROOT, a.rel, a.content);
        return textResult({ ok: true, rel: a.rel, abs });
      }
      case 'summarize_doc': {
        if (!a.rel) return textResult('缺少 rel', true);
        const abs = archive.reveal(ROOT, a.rel);
        const r = summarize.analyzeFile(abs);
        if (!r) return textResult('无法解析该文档（可能是二进制或过大）', true);
        return textResult(Object.assign({ rel: a.rel }, r));
      }
      case 'import_memories': {
        const src = memoryImport.discoverSources(ROOT);
        return textResult({ sources: src.map(s => ({ id: s.id, platform: s.platform, name: s.name, file: s.file, lines: s.lines })), hint: '如需执行导入，请在 AgentVault 软件的「导入长期记忆」面板中勾选导入。' });
      }
      default:
        return textResult('未知工具：' + name, true);
    }
  } catch (e) {
    return textResult('执行失败：' + (e && e.message || e), true);
  }
}

function handleMessage(msg) {
  const id = msg.id;
  const method = msg.method;
  if (method === 'initialize' || method === 'init') {
    return {
      jsonrpc: '2.0', id,
      result: {
        protocolVersion: msg.params && msg.params.protocolVersion || '2024-11-05',
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'agentvault', version: '1.0.0' }
      }
    };
  }
  if (method === 'ping') return { jsonrpc: '2.0', id, result: {} };
  if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
  if (method === 'tools/call') {
    const p = msg.params || {};
    const r = callTool(p.name, p.arguments || {});
    return { jsonrpc: '2.0', id, result: r };
  }
  if (method && method.startsWith('notifications/')) return null; // 通知无需回复
  return { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found: ' + method } };
}

// ---- stdio 传输：按行读取 JSON-RPC（self-test 时不监听 stdin，避免挂起）----
let buffer = '';
if (!SELF_TEST) {
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    buffer += chunk;
    let idx;
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); }
      catch { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) + '\n'); continue; }
      const resp = handleMessage(msg);
      if (resp) process.stdout.write(JSON.stringify(resp) + '\n');
    }
  });
  process.stdin.on('end', () => process.exit(0));
}

// 自检：只在临时目录里跑，跑完清理并退出，绝不污染真实资料库
if (SELF_TEST) {
  try {
    archive.initArchive(ROOT);
    const list = handleMessage({ id: 1, method: 'tools/list' });
    console.log('MCP root:', ROOT);
    console.log('Tools:', list.result.tools.map(t => t.name).join(', '));
    const w = callTool('write_doc', { rel: '_mcp_test/hello.md', content: '# 测试\n\nMCP 写入成功。' });
    console.log('write_doc:', w.content[0].text.replace(/\n/g, ' ').slice(0, 100));
    const s = callTool('search_library', { query: 'MCP 写入成功' });
    console.log('search_library:', s.content[0].text.replace(/\n/g, ' ').slice(0, 120));
    const a = callTool('append_memory', { content: '- 测试记忆：MCP 自检' });
    console.log('append_memory:', a.content[0].text.replace(/\n/g, ' ').slice(0, 100));
    const esc = callTool('archive_artifact', { project: '../../逃逸项目', filename: 'x.txt', content: 'x' });
    console.log('路径穿越防护:', esc.content[0].text.replace(/\n/g, ' ').slice(0, 100));
    const b = callTool('list_books', {});
    console.log('list_books:', b.content[0].text.replace(/\n/g, ' ').slice(0, 100));
  } catch (e) { console.error('self-test failed:', e.message); }
  try { fs.rmSync(ROOT, { recursive: true, force: true }); } catch {}
  process.exit(0);
}
