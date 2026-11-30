'use strict';
/*
 * 时间线视图：把归档内所有文件按修改日期（YYYY-MM-DD）倒序聚合，
 * 展示「某天有哪些 Agent 产出了什么」，是项目独有数据的可视化。
 */
const fs = require('fs');
const path = require('path');

function collect(root, dir, out, depth) {
  if (depth > 10) return;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) { collect(root, abs, out, depth + 1); continue; }
    if (!e.isFile()) continue;
    let st;
    try { st = fs.statSync(abs); } catch { continue; }
    out.push({
      rel: path.relative(root, abs),
      name: e.name,
      mtime: st.mtime.toISOString(),
      size: st.size,
      project: path.relative(root, dir).split(path.sep)[0] || '(根目录)'
    });
  }
}

function timeline(root, opts) {
  const o = opts || {};
  const limit = Math.max(1, Math.min(200, o.limit || 60));
  const files = [];
  collect(root, root, files, 0);
  files.sort((a, b) => b.mtime.localeCompare(a.mtime));
  const byDay = new Map();
  for (const f of files) {
    const day = f.mtime.slice(0, 10);
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(f);
  }
  const days = [...byDay.entries()].slice(0, limit).map(([date, items]) => ({
    date,
    count: items.length,
    items: items.map(f => Object.assign({}, f, {
      isMd: /\.md$/i.test(f.name),
      kind: f.project === '(根目录)' ? 'memory' : 'artifact'
    }))
  }));
  const totalSize = files.reduce((a, f) => a + f.size, 0);
  return {
    days,
    totalFiles: files.length,
    totalDays: byDay.size,
    totalSize,
    projects: [...new Set(files.map(f => f.project))].filter(p => p !== '(根目录)').length
  };
}

// ---------- 思维导图：日期 → Agent → 项目产物 ----------
// 从内容标记与文件名推断 agent 来源。优先级：明确标记 > 文件名/路径关键词 > 未标注。
const AGENT_PATTERNS = [
  { id: 'claude-code', name: 'Claude Code', re: /claude[\s_-]?code|claude/i },
  { id: 'cursor', name: 'Cursor', re: /cursor/i },
  { id: 'workbuddy', name: 'WorkBuddy', re: /workbuddy/i },
  { id: 'codex', name: 'Codex', re: /codex|openai[\s_-]?code/i },
  { id: 'copilot', name: 'GitHub Copilot', re: /copilot/i },
  { id: 'gemini', name: 'Gemini', re: /gemini|bard/i },
  { id: 'qoder', name: 'Qoder', re: /qoder|qcode/i },
  { id: 'opencode', name: 'OpenCode', re: /opencode/i },
  { id: 'agentvault', name: 'AgentVault', re: /agentvault/i }
];
const UNKNOWN = { id: 'unknown', name: '未标注' };

function detectAgentFromPath(rel) {
  const s = String(rel || '');
  for (const a of AGENT_PATTERNS) if (a.re.test(s)) return { id: a.id, name: a.name };
  return null;
}

// 从 markdown 内容里找来源标记（记忆导入块、frontmatter 等）
function detectAgentFromContent(abs, name) {
  if (!/\.(md|txt|jsonl)$/i.test(name)) return null;
  let text = '';
  try {
    const size = fs.statSync(abs).size;
    if (size <= 512 * 1024) text = fs.readFileSync(abs, 'utf8');
  } catch { return null; }
  if (!text) return null;
  // 记忆导入块：<!-- AgentVault 导入开始 | 来源：Claude Code | ... -->
  const importRe = /AgentVault\s*导入开始[^\n]*?来源[：:]\s*([^\s|\n|]+(?:[^\n|]*?)?)\s*[|｜]/g;
  let m;
  while ((m = importRe.exec(text)) !== null) {
    const label = m[1].trim();
    for (const a of AGENT_PATTERNS) if (a.re.test(label)) return { id: a.id, name: a.name };
    if (label) return { id: 'custom:' + label, name: label };
  }
  // frontmatter: agent: xxx / source: xxx / 来源: xxx
  const fm = text.slice(0, 2000).match(/(?:^|\n)\s*(?:agent|source|来源|generator)\s*[：:]\s*([^\n]+)/i);
  if (fm) {
    const label = fm[1].trim().replace(/^["']|["']$/g, '');
    for (const a of AGENT_PATTERNS) if (a.re.test(label)) return { id: a.id, name: a.name };
    if (label) return { id: 'custom:' + label, name: label };
  }
  return null;
}

function detectAgent(root, f) {
  return detectAgentFromContent(f.abs, f.name) || detectAgentFromPath(f.rel) || UNKNOWN;
}

function map(root, opts) {
  const o = opts || {};
  const limit = Math.max(1, Math.min(365, o.limit || 60));
  const files = [];
  collect(root, root, files, 0);
  files.sort((a, b) => b.mtime.localeCompare(a.mtime));

  // 按日期 → agent → 项目 聚合
  const byDay = new Map();
  for (const f of files) {
    const day = f.mtime.slice(0, 10);
    const agent = detectAgent(root, f);
    if (!byDay.has(day)) byDay.set(day, new Map());
    const agents = byDay.get(day);
    const key = agent.id;
    if (!agents.has(key)) agents.set(key, { id: key, name: agent.name, projects: new Map() });
    const projects = agents.get(key).projects;
    const proj = f.project || '(根目录)';
    if (!projects.has(proj)) projects.set(proj, { name: proj, files: [] });
    projects.get(proj).files.push({
      rel: f.rel, name: f.name, mtime: f.mtime, size: f.size,
      isMd: /\.md$/i.test(f.name), kind: f.project === '(根目录)' ? 'memory' : 'artifact'
    });
  }

  const days = [...byDay.entries()].slice(0, limit).map(([date, agents]) => ({
    date,
    id: 'day-' + date,
    children: [...agents.values()].map(ag => ({
      id: 'agent-' + date + '-' + ag.id,
      agentId: ag.id,
      name: ag.name,
      kind: 'agent',
      children: [...ag.projects.values()].map(pr => ({
        id: 'proj-' + date + '-' + ag.id + '-' + encodeURIComponent(pr.name),
        name: pr.name,
        kind: 'project',
        children: pr.files.map(f => ({
          id: 'file-' + encodeURIComponent(f.rel),
          name: f.name, rel: f.rel, mtime: f.mtime, size: f.size,
          isMd: f.isMd, kind: f.kind, kindNode: 'file'
        }))
      }))
    }))
  }));

  const agentIds = new Set();
  for (const [, agents] of byDay) for (const id of agents.keys()) agentIds.add(id);
  return {
    days,
    totalFiles: files.length,
    totalDays: byDay.size,
    agents: [...agentIds],
    unknownName: UNKNOWN.name
  };
}

module.exports = { timeline, map, detectAgentFromPath };
