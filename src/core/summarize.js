'use strict';
/*
 * 本地启发式摘要 + 标签/双链解析。
 * 摘要：从正文中挑出代表性句子（标题、结论句优先），拼成一句话；不调用任何外部模型。
 * 标签：#tag（行内）；双链：[[目标]]。归档时生成并存到 .meta.json，也可以即时算。
 */
const fs = require('fs');
const path = require('path');

const STOP = /^(的|了|和|是|在|我|你|他|这|那|有|就|都|而|及|与|或|一个|一种|一些|可以|需要|应该|通过|使用|进行|对于|关于|我们|用户|本次|本次会话)$/;

function cleanLine(line) {
  return String(line || '')
    .replace(/^[\s>#*\-\d.]+/, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')   // markdown 链接
    .replace(/!\[[^\]]*\]/g, '')               // 图片
    .replace(/`[^`]*`/g, '')
    .replace(/[\*_~]/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function sentenceScore(s) {
  let score = 0;
  if (s.length >= 12 && s.length <= 90) score += 2;
  if (/(总结|结论|要点|核心|关键|因此|所以|决定|实现|完成|结果|建议)/.test(s)) score += 3;
  if (/^[A-Za-z0-9]/.test(s)) score -= 1;
  if (/^(http|www|\/|C:)/.test(s)) score -= 4;
  return score;
}

// 从 markdown 正文生成一句话摘要
function summarize(text, maxLen) {
  maxLen = maxLen || 90;
  const lines = String(text || '').split(/\r?\n/);
  let firstHeading = '';
  const candidates = [];
  for (const raw of lines) {
    const t = raw.trim();
    if (!t || /^---+$/.test(t) || /^```/.test(t)) continue;
    if (/^#{1,6}\s+/.test(t)) {
      if (!firstHeading) firstHeading = cleanLine(t.replace(/^#{1,6}\s+/, ''));
      continue;
    }
    if (/^\|/.test(t) || /^<!--/.test(t) || /^[-*+]\s*$/.test(t)) continue;
    const c = cleanLine(t);
    if (c.length >= 6) candidates.push(c);
  }
  // 按句子再切一次，取得分最高的一句
  const sentences = [];
  for (const c of candidates) {
    for (const s of c.split(/(?<=[。！？!?；;])/)) {
      const ss = s.trim();
      if (ss.length >= 8) sentences.push(ss);
    }
  }
  sentences.sort((a, b) => sentenceScore(b) - sentenceScore(a));
  let summary = sentences[0] || firstHeading || '';
  if (!summary) return '';
  // 去停用词式简化：若句子过长，截到标点或字数
  if (summary.length > maxLen) {
    let cut = summary.slice(0, maxLen);
    const p = Math.max(cut.lastIndexOf('。'), cut.lastIndexOf('；'), cut.lastIndexOf('，'));
    summary = (p > maxLen * 0.5 ? cut.slice(0, p + 1) : cut) + '…';
  }
  return summary;
}

// 提取 #标签（排除 markdown 标题行、hex 颜色、纯数字）
function extractTags(text) {
  const tags = new Set();
  for (const raw of String(text || '').split(/\r?\n/)) {
    if (/^#{1,6}\s/.test(raw.trim())) continue;
    let m, re = /(?:^|[\s(（])#([^\s#，。、)）]+)/g;
    while ((m = re.exec(raw))) {
      const tag = m[1].replace(/[.,;:!?，。；：！？]+$/, '');
      if (!tag || /^[0-9a-fA-F]{3,8}$/.test(tag) || /^\d+$/.test(tag)) continue;
      if (tag.length > 24) continue;
      tags.add(tag);
    }
  }
  return [...tags].slice(0, 30);
}

// 提取 [[双链]]
function extractLinks(text) {
  const links = new Set();
  const re = /\[\[([^\]]{1,120})\]\]/g;
  let m;
  while ((m = re.exec(String(text || '')))) {
    const target = m[1].split('|')[0].trim();
    if (target) links.add(target);
  }
  return [...links].slice(0, 50);
}

// 解析某个文档，返回 { summary, tags, links }；二进制或大文件返回空
function analyzeFile(abs, maxBytes) {
  let st;
  try { st = fs.statSync(abs); } catch { return null; }
  if (st.size > (maxBytes || 512 * 1024) || st.size === 0) return null;
  let text;
  try { text = fs.readFileSync(abs, 'utf8'); } catch { return null; }
  if (/\u0000/.test(text.slice(0, 1024))) return null;
  return { summary: summarize(text), tags: extractTags(text), links: extractLinks(text) };
}

module.exports = { summarize, extractTags, extractLinks, analyzeFile };
