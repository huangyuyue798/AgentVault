'use strict';
const { skillPath } = require('./paths');

// 平台无关的"归档规则"正文：告诉各平台 Agent 把产物与长期记忆写入归档根目录。
// archiveRoot 由软件注入时替换为绝对路径；用正斜杠确保三平台一致。
function buildBody(archiveRoot) {
  const root = skillPath(archiveRoot);
  return `把本次**产物**与**长期记忆**归档到 \`${root}\`：

1. 产物：本次所有交付文件放进一个文件夹 \`${root}/<项目名>/\`（一个项目一个文件夹，多个产物都放里面，别拆散；直接建在根目录，不要嵌套日期目录）。
2. 记忆：用户明确的长期偏好/约定，追加一行到 \`${root}/MEMORY.md\`：\`- YYYY-MM-DD: 内容\`；不覆盖旧条目。
3. 重复内容不重复写；目录不可写就跳过并说明，不中断主任务。只写这两个目录，不归档密钥等敏感内容。`;
}

// 触发短语：写进 skill 的 description / when_to_use，让模型在用户说这些话时自动加载 skill。
// 首句就是最核心用途（skill 清单里 description 会被截断，核心用途必须前置）。
const TRIGGER_DESC = '把本次会话的交付产物与用户长期记忆归档到本地 AgentVault 资料库。' +
  '用户说「归档到本地资料库」「归档产物」「保存到资料库」「存到 AgentVault」「把成果归档」「记录这条偏好」时务必使用本技能。';
const TRIGGER_WHEN = '当用户要求归档/保存产物到资料库，或表达需要长期记住的偏好、约定、事实时触发。' +
  '示例触发语：「归档到本地资料库」「把这次的产物归档」「保存到资料库」「记一下：我喜欢用中文回复」「存到 AgentVault」。';

// Skill 完整工作流正文：第一行就写死资料库绝对路径，杜绝 agent 到处搜索。
function buildSkillBody(archiveRoot) {
  const root = skillPath(archiveRoot);
  return `# 本地资料库归档技能

## 资料库位置（直接用，不要搜索）
**归档根目录：\`${root}\`**
这就是本地资料库的绝对路径。优先直接使用，不要去搜索别的地方。
- 目录若已存在：直接往里写。
- 目录若不存在（软件可能被移动过）：先检查环境变量 AGENTVAULT_ROOT 是否指向资料库；再在用户主目录和常见盘符下找名为「资料库」且含 MEMORY.md 的文件夹；都找不到时再 mkdir 创建上述路径。
路径用正斜杠 / 即可，Windows 下同样有效。

## 触发时机
当用户说「归档到本地资料库」「归档产物」「保存到资料库」「存到 AgentVault」「把成果归档」，
或明确表达要长期记住的偏好/约定/事实时，按下面流程执行。

## 执行流程

### 1. 归档产物（交付文件）
- 把本次会话产生的所有交付文件（报告、代码、文档、图片、导出文件等）放进一个项目文件夹：
  \`${root}/<项目名>/\`
- 一个项目一个文件夹，该项目的多个产物都放进去，不要拆散。
- 直接建在归档根目录下，**不要**嵌套日期目录或其他层级。
- 项目名用简短中文或英文，不含 / \\ : * ? " < > | 等非法字符。

### 2. 归档长期记忆
- 仅在用户明确表达「长期记住」「以后都这样」「我的偏好是」等持久意愿时才写记忆。
- 追加一行到 \`${root}/MEMORY.md\`，格式：\`- YYYY-MM-DD: 内容\`（日期用当天）。
- **只追加，不覆盖**已有条目；同样的内容不要重复写。
- 一次性任务、临时信息不要写进 MEMORY.md。

### 3. 收尾
- 完成后简要说明归档到了哪里（项目文件夹路径 / 记忆条目）。
- 目录不可写就跳过并说明原因，不要因此中断用户的主任务。
- 只写上面这两个位置，不要把密钥、token、密码等敏感内容归档。`;
}

function frontmatter(name, description, extra) {
  const lines = ['---', `name: ${name}`, `description: ${description}`];
  for (const [k, v] of Object.entries(extra || {})) lines.push(`${k}: ${v}`);
  lines.push('---', '');
  return lines.join('\n');
}

const BEGIN = '<!-- AgentVault 注入开始 -->';
const END = '<!-- AgentVault 注入结束 -->';

// 独立 skill 文件（SKILL.md / .mdc）：完整工作流，frontmatter 的 description 带触发短语
function render(platformId, archiveRoot) {
  const body = buildSkillBody(archiveRoot);
  // Claude Code / WorkBuddy 支持 when_to_use 补充触发语；其余平台靠 description
  const supportsWhen = ['claude-code', 'workbuddy'].includes(platformId);
  const extra = {};
  if (supportsWhen) extra.when_to_use = TRIGGER_WHEN;
  switch (platformId) {
    case 'claude-code':
      extra['allowed-tools'] = 'Read Write Bash';
      return frontmatter('agent-vault', TRIGGER_DESC, extra) + body + '\n';
    case 'workbuddy':
      extra['allowed-tools'] = 'Read, Write, Bash';
      return frontmatter('agent-vault', TRIGGER_DESC, extra) + body + '\n';
    case 'cursor':
      // Cursor .mdc：description 决定何时应用，globs 留空避免误触发
      extra.alwaysApply = 'false';
      return frontmatter('agent-vault', TRIGGER_DESC, extra) + body + '\n';
    case 'codex':
    case 'pi':
    case 'dsh':
    case 'qcode':
    case 'opencode':
    case 'zcode':
      extra['allowed-tools'] = 'Read, Write, Bash';
      return frontmatter('agent-vault', TRIGGER_DESC, extra) + body + '\n';
    default:
      return body + '\n';
  }
}

// 指令文件（CLAUDE.md / AGENTS.md / MEMORY.md）：极简"指路"块。
// 完整流程放在 skill 里；这里只负责让用户说"归档"时 agent 知道去加载 skill，
// 避免把规则塞进记忆导致 agent 反复推理、找不到资料库位置。
function renderBlock(platformId, archiveRoot) {
  const label = ({
    'claude-code': 'Claude Code', 'cursor': 'Cursor', 'workbuddy': 'WorkBuddy', 'codex': 'Codex',
    'pi': 'Pi', 'dsh': 'DSH', 'qcode': 'Qcode / Qoder', 'opencode': 'OpenCode', 'zcode': 'ZCode'
  })[platformId] || platformId;
  const root = skillPath(archiveRoot);
  const body = `本地资料库归档目录：\`${root}\`。
已安装 \`agent-vault\` 技能。当用户说「归档到本地资料库」「归档产物」「保存到资料库」「存到 AgentVault」或要求长期记住某事时，**立即加载并使用 agent-vault 技能**执行归档，不要自行推理路径或把内容写进本文件。技能里有完整流程和资料库绝对路径。`;
  return `${BEGIN}\n\n## AgentVault 归档技能入口（${label} · 自动生成，请勿手动修改本块）\n\n${body}\n\n${END}`;
}

// 在文本中替换/插入标记块；找不到标记则追加到末尾，绝不吞掉用户原有内容
function upsertBlock(existing, block) {
  const text = existing || '';
  const escapedBegin = BEGIN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const escapedEnd = END.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(escapedBegin + '[\\s\\S]*?' + escapedEnd, 'g');
  if (re.test(text)) return text.replace(re, block);
  return text.trimEnd() + '\n\n' + block + '\n';
}

// 摘除标记块，返回 {text, removed}
function stripBlock(existing) {
  const text = existing || '';
  const escapedBegin = BEGIN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const escapedEnd = END.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp('\\n*' + escapedBegin + '[\\s\\S]*?' + escapedEnd + '\\n*', 'g');
  const out = text.replace(re, '\n');
  return { text: out.trimEnd() + (out.trimEnd() ? '\n' : ''), removed: out !== text };
}

function hasBlock(text) {
  return !!text && text.includes(BEGIN) && text.includes(END);
}

module.exports = { render, renderBlock, upsertBlock, stripBlock, hasBlock, buildBody, BEGIN, END };
