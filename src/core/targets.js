'use strict';
/*
 * 把“发现的平台根目录”映射成具体注入目标。
 * 每个平台给出两类落点：
 *   - skill：平台官方约定的独立 skill 指令文件
 *   - instruction：平台读取的全局指令文件（用标记块，保留用户内容）
 * 参考了 Claude/Cursor/WorkBuddy/Codex 官方文档与成熟注入器的多落点策略。
 */
const path = require('path');

function targetsFor(hit) {
  const root = hit.root;
  const id = hit.platformId;
  const out = [];

  // 描述文案统一：skill 是核心（触发式技能，含资料库绝对路径）；instruction 只是"指路"入口块
  const SKILL_DESC = '★ 归档技能（核心）：说「归档到本地资料库」时自动触发，含资料库绝对路径';
  const ENTRY_DESC = '技能入口提示（辅助）：只提示 agent 去用归档技能';
  if (id === 'claude-code') {
    out.push({ mode: 'skill', target: path.join(root, 'skills', 'agent-vault', 'SKILL.md'), desc: SKILL_DESC });
    out.push({ mode: 'instruction', target: path.join(root, 'CLAUDE.md'), desc: ENTRY_DESC + '（CLAUDE.md）' });
  } else if (id === 'cursor') {
    if (hit.isProject) {
      out.push({ mode: 'skill', target: path.join(root, '.cursor', 'rules', 'agent-vault.mdc'), desc: SKILL_DESC + '（项目 .mdc）' });
      out.push({ mode: 'instruction', target: path.join(root, 'AGENTS.md'), desc: ENTRY_DESC + '（AGENTS.md）' });
    } else {
      out.push({ mode: 'skill', target: path.join(root, 'rules', 'agent-vault.mdc'), desc: SKILL_DESC + '（用户 .mdc）' });
      out.push({ mode: 'instruction', target: path.join(root, 'AGENTS.md'), desc: ENTRY_DESC + '（AGENTS.md）' });
    }
  } else if (id === 'workbuddy') {
    out.push({ mode: 'skill', target: path.join(root, 'skills', 'agent-vault', 'SKILL.md'), desc: SKILL_DESC });
    out.push({ mode: 'instruction', target: path.join(root, 'MEMORY.md'), desc: ENTRY_DESC + '（MEMORY.md）' });
  } else if (id === 'codex') {
    out.push({ mode: 'instruction', target: path.join(root, 'AGENTS.md'), desc: ENTRY_DESC + '（AGENTS.md）' });
    out.push({ mode: 'skill', target: path.join(root, 'skills', 'agent-vault', 'SKILL.md'), desc: SKILL_DESC });
  } else if (id === 'pi') {
    out.push({ mode: 'instruction', target: path.join(root, 'AGENTS.md'), desc: ENTRY_DESC + '（AGENTS.md）' });
    out.push({ mode: 'skill', target: path.join(root, 'skills', 'agent-vault', 'SKILL.md'), desc: SKILL_DESC });
  } else if (id === 'dsh') {
    out.push({ mode: 'instruction', target: path.join(root, 'AGENTS.md'), desc: ENTRY_DESC + '（AGENTS.md）' });
    out.push({ mode: 'skill', target: path.join(root, 'skills', 'agent-vault', 'SKILL.md'), desc: SKILL_DESC });
  } else if (id === 'qcode') {
    // Qoder CN：静态记忆是 AGENTS.md（用户级 ~/.qoder-cn/AGENTS.md）；
    // memory/MEMORY.md 是自动记忆索引（需 QODERCN_MEMORY=1 才启用），不适合写入口提示。
    out.push({ mode: 'instruction', target: path.join(root, 'AGENTS.md'), desc: ENTRY_DESC + '（AGENTS.md）' });
    out.push({ mode: 'skill', target: path.join(root, 'skills', 'agent-vault', 'SKILL.md'), desc: SKILL_DESC });
  } else if (id === 'opencode') {
    out.push({ mode: 'instruction', target: path.join(root, 'AGENTS.md'), desc: ENTRY_DESC + '（AGENTS.md）' });
    out.push({ mode: 'skill', target: path.join(root, 'skills', 'agent-vault', 'SKILL.md'), desc: SKILL_DESC });
  } else if (id === 'zcode') {
    out.push({ mode: 'instruction', target: path.join(root, 'AGENTS.md'), desc: ENTRY_DESC + '（AGENTS.md）' });
    out.push({ mode: 'skill', target: path.join(root, 'skills', 'agent-vault', 'SKILL.md'), desc: SKILL_DESC });
  }
  return out.map(t => Object.assign({}, t, {
    platformId: id,
    source: hit.source,
    sourceLabel: hit.label,
    configRoot: root
  }));
}

module.exports = { targetsFor };
