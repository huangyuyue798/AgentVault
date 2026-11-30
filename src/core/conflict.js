'use strict';
/*
 * 记忆冲突检测：扫描 MEMORY.md 中的条目，找出「同一主题、相反倾向」的可疑矛盾对。
 * 纯本地启发式：用对立词表 + 主题关键词重合度判断，只做提示、不改动任何内容。
 */
const fs = require('fs');
const path = require('path');

// 对立倾向词对：[肯定词, 否定词]（出现一侧即记为倾向）
const POLARITY = [
  { pos: /喜欢|偏好|要用|使用|启用|开启|支持|是|需要/, neg: /不喜欢|讨厌|不要用|不用|禁用|关闭|不支持|不是|不需要/ },
  { pos: /深色|暗色/, neg: /浅色|亮色/ },
  { pos: /中文/, neg: /英文/ },
  { pos: /红/, neg: /绿/ },
  { pos: /增加|添加/, neg: /减少|删除|移除/ }
];

// 主题词：提取 2-6 字的中文词/英文词，作为重合度依据
function topics(line) {
  const s = String(line).replace(/^\s*[-*>]\s+/, '').replace(/^\d{4}-\d{2}-\d{2}[:：]?\s*/, '');
  const words = new Set();
  const runs = s.match(/[\u4e00-\u9fa5]{2,}/g) || [];
  for (const run of runs) {
    for (let i = 0; i + 2 <= run.length; i++) {
      const w = run.slice(i, i + 2);
      if (!/^(用户|这次|一个|可以|应该|这个|那个|需要|使用|不要|回复|偏好)$/.test(w)) words.add(w);
    }
  }
  const en = s.match(/[a-zA-Z][a-zA-Z0-9_-]{2,}/g) || [];
  for (const w of en) words.add(w.toLowerCase());
  return words;
}

function loadEntries(memFile) {
  let text = '';
  try { text = fs.readFileSync(memFile, 'utf8'); } catch { return []; }
  const out = [];
  let inBlock = false, blockSrc = '';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (/^<!--\s*AgentVault 导入开始/.test(line)) {
      inBlock = true;
      const m = line.match(/来源：([^|]+)/);
      blockSrc = m ? m[1].trim() : '导入';
      continue;
    }
    if (/^<!--\s*AgentVault 导入结束/.test(line)) { inBlock = false; blockSrc = ''; continue; }
    if (!line || /^#/.test(line) || /^<!--/.test(line) || /^>/.test(line)) continue;
    if (/^[-*+]\s+/.test(line) || /^\d+[.)]\s+/.test(line)) {
      out.push({ text: line.replace(/^\s*[-*+\d.)]\s+/, ''), line, source: inBlock ? blockSrc : '原有记忆' });
    }
  }
  return out;
}

function polarity(line) {
  for (const p of POLARITY) {
    const hasNeg = p.neg.test(line), hasPos = p.pos.test(line);
    // 否定优先：避免「不要用」被「要用」子串误判为肯定
    if (hasNeg) return -1;
    if (hasPos) return 1;
  }
  return 0;
}

// 属性值对立词对：两条记忆分别命中一侧即视为潜在冲突
const OPPOSITES = [
  ['深色', '浅色'], ['暗色', '亮色'], ['中文', '英文'],
  ['启用', '禁用'], ['开启', '关闭'], ['增加', '删除'], ['添加', '移除']
];

function oppositeHint(a, b) {
  for (const [x, y] of OPPOSITES) {
    if ((a.includes(x) && b.includes(y)) || (a.includes(y) && b.includes(x))) return x + ' ↔ ' + y;
  }
  return '';
}

function detect(archiveRoot) {
  const memFile = path.join(archiveRoot, 'MEMORY.md');
  const entries = loadEntries(memFile);
  const enriched = entries.map(e => Object.assign({}, e, { topics: topics(e.text), pol: polarity(e.text), low: e.text.toLowerCase() }));
  const pairs = [];
  const seen = new Set();
  for (let i = 0; i < enriched.length; i++) {
    for (let j = i + 1; j < enriched.length; j++) {
      const a = enriched[i], b = enriched[j];
      let shared = 0;
      for (const t of a.topics) if (b.topics.has(t)) shared++;
      if (shared < 1) continue;
      const opposite = oppositeHint(a.low, b.low);
      const polConflict = !!a.pol && !!b.pol && a.pol !== b.pol;
      if (!opposite && !polConflict) continue;
      const key = i + '-' + j;
      if (seen.has(key)) continue;
      seen.add(key);
      pairs.push({
        a: a.line, b: b.line,
        sourceA: a.source, sourceB: b.source,
        reason: opposite ? '属性对立：' + opposite : '倾向相反',
        shared: [...a.topics].filter(t => b.topics.has(t)).slice(0, 5)
      });
    }
  }
  return { count: pairs.length, pairs: pairs.slice(0, 60), total: entries.length, file: memFile };
}

module.exports = { detect, loadEntries };
