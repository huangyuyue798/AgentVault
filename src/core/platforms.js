'use strict';
const path = require('path');
const os = require('os');
const { exists } = require('./paths');

// 九个 Agent 平台的“注入契约”：官方约定目录 + 文件格式 + frontmatter 字段。
// 所有路径都支持 user（用户级，全机器）与 project（项目级，单仓库）两种作用域。
// 路径约定来源：官方文档 + 本机实测目录结构（见使用说明末尾）。
const PLATFORMS = [
  {
    id: 'claude-code',
    name: 'Claude Code',
    color: '#D97757',
    doc: 'https://code.claude.com/docs/en/skills',
    note: '★ 归档技能 SKILL.md：说「归档到本地资料库」自动触发，含绝对路径；CLAUDE.md 只写入口提示',
    noteEn: '★ Archiving skill SKILL.md: auto-triggers on "archive to local library", includes absolute path; CLAUDE.md only gets an entry hint',
    userDir: () => path.join(os.homedir(), '.claude', 'skills'),
    projectDir: (p) => path.join(p, '.claude', 'skills'),
    skillDirName: 'agent-vault',
    file: 'SKILL.md',
    format: 'claude',
    detect: () => [path.join(os.homedir(), '.claude')]
  },
  {
    id: 'cursor',
    name: 'Cursor',
    color: '#1D9E75',
    doc: 'https://cursor.com/docs/rules',
    note: '★ 归档技能 .mdc：说「归档到本地资料库」自动触发；AGENTS.md 只写入口提示',
    noteEn: '★ Archiving skill .mdc: auto-triggers on "archive to local library"; AGENTS.md only gets an entry hint',
    userDir: () => path.join(os.homedir(), '.cursor', 'rules'),
    projectDir: (p) => path.join(p, '.cursor', 'rules'),
    skillDirName: '',
    file: 'agent-vault.mdc',
    format: 'cursor',
    detect: () => [path.join(os.homedir(), '.cursor')]
  },
  {
    id: 'workbuddy',
    name: 'WorkBuddy',
    color: '#5B6BF5',
    doc: 'https://www.workbuddy.cn/docs/cli/skills',
    note: '★ 归档技能 SKILL.md：说「归档到本地资料库」自动触发，含绝对路径；MEMORY.md 只写入口提示',
    noteEn: '★ Archiving skill SKILL.md: auto-triggers on "archive to local library", includes absolute path; MEMORY.md only gets an entry hint',
    userDir: () => path.join(os.homedir(), '.workbuddy', 'skills'),
    projectDir: (p) => path.join(p, '.workbuddy', 'skills'),
    skillDirName: 'agent-vault',
    file: 'SKILL.md',
    format: 'workbuddy',
    detect: () => [path.join(os.homedir(), '.workbuddy')]
  },
  {
    id: 'codex',
    name: 'Codex',
    color: '#10A37F',
    doc: 'https://developers.openai.com/codex/guides/agents-md/',
    note: '★ 归档技能 SKILL.md：说「归档到本地资料库」自动触发；AGENTS.md 只写入口提示',
    noteEn: '★ Archiving skill SKILL.md: auto-triggers on "archive to local library", includes absolute path; AGENTS.md only gets an entry hint',
    userDir: () => path.join(os.homedir(), '.codex'),
    projectDir: (p) => p,
    skillDirName: '',
    file: 'AGENTS.md',
    format: 'codex',
    detect: () => [path.join(os.homedir(), '.codex')]
  },
  {
    id: 'pi',
    name: 'Pi',
    color: '#8B5CF6',
    doc: 'https://github.com/mariozeats/pi',
    note: '归档技能放 skills/ 子目录（说「归档到本地资料库」自动触发）；AGENTS.md 只写入口提示',
    noteEn: 'Archiving skill in skills/ subdir (auto-triggers on "archive to local library"); AGENTS.md only gets an entry hint',
    userDir: () => path.join(os.homedir(), '.pi', 'agent'),
    projectDir: (p) => path.join(p, '.pi', 'agent'),
    skillDirName: 'skills',
    file: 'AGENTS.md',
    format: 'pi',
    detect: () => [path.join(os.homedir(), '.pi', 'agent')]
  },
  {
    id: 'dsh',
    name: 'DSH',
    color: '#0EA5E9',
    doc: 'https://www.dsh.ai/',
    note: '归档技能放 skills/ 子目录（说「归档到本地资料库」自动触发）；AGENTS.md 只写入口提示',
    noteEn: 'Archiving skill in skills/ subdir (auto-triggers on "archive to local library"); AGENTS.md only gets an entry hint',
    userDir: () => path.join(os.homedir(), '.dsh'),
    projectDir: (p) => path.join(p, '.dsh'),
    skillDirName: 'skills',
    file: 'AGENTS.md',
    format: 'dsh',
    detect: () => [path.join(os.homedir(), '.dsh')]
  },
  {
    id: 'qcode',
    name: 'Qcode / Qoder',
    color: '#F59E0B',
    doc: 'https://qoder.com/',
    note: '★ 归档技能 skills/agent-vault/SKILL.md（说「归档到本地资料库」自动触发）；AGENTS.md 只写入口提示。注：memory/MEMORY.md 是自动记忆索引，不是静态指令',
    noteEn: '★ Archiving skill at skills/agent-vault/SKILL.md (auto-triggers on "archive to local library"); AGENTS.md only gets an entry hint. Note: memory/MEMORY.md is an auto-memory index, not a static instruction',
    userDir: () => path.join(os.homedir(), '.qoder-cn'),
    projectDir: (p) => path.join(p, '.qoder'),
    skillDirName: path.join('skills', 'agent-vault'),
    file: 'SKILL.md',
    format: 'qcode',
    detect: () => [path.join(os.homedir(), '.qoder-cn'), path.join(os.homedir(), '.qoder')]
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    color: '#14B8A6',
    doc: 'https://opencode.ai/docs/',
    note: '归档技能放 skills/ 子目录（说「归档到本地资料库」自动触发）；AGENTS.md 只写入口提示',
    noteEn: 'Archiving skill in skills/ subdir (auto-triggers on "archive to local library"); AGENTS.md only gets an entry hint',
    userDir: () => path.join(os.homedir(), '.config', 'opencode'),
    projectDir: (p) => path.join(p, '.opencode'),
    skillDirName: 'skills',
    file: 'AGENTS.md',
    format: 'opencode',
    detect: () => [path.join(os.homedir(), '.config', 'opencode')]
  },
  {
    id: 'zcode',
    name: 'ZCode',
    color: '#EC4899',
    doc: 'https://zcode.ai/',
    note: '归档技能放 skills/ 子目录（说「归档到本地资料库」自动触发）；AGENTS.md 只写入口提示',
    noteEn: 'Archiving skill in skills/ subdir (auto-triggers on "archive to local library"); AGENTS.md only gets an entry hint',
    userDir: () => path.join(os.homedir(), '.zcode'),
    projectDir: (p) => path.join(p, '.zcode'),
    skillDirName: 'skills',
    file: 'AGENTS.md',
    format: 'zcode',
    detect: () => [path.join(os.homedir(), '.zcode')]
  }
];

function byId(id) { return PLATFORMS.find(p => p.id === id); }

function targetPath(platform, scope, projectPath) {
  const base = scope === 'user' ? platform.userDir() : platform.projectDir(projectPath);
  const dir = platform.skillDirName ? path.join(base, platform.skillDirName) : base;
  return path.join(dir, platform.file);
}

function detect(platform, projectPath) {
  const hints = platform.detect();
  if (projectPath) hints.push(platform.projectDir(projectPath));
  return hints.some(exists);
}

function listStatus(projectPath) {
  return PLATFORMS.map(p => ({
    id: p.id, name: p.name, color: p.color, note: p.note, noteEn: p.noteEn, doc: p.doc,
    detected: detect(p, projectPath),
    userTarget: targetPath(p, 'user', projectPath),
    projectTarget: projectPath ? targetPath(p, 'project', projectPath) : null
  }));
}

module.exports = { PLATFORMS, byId, targetPath, detect, listStatus };
