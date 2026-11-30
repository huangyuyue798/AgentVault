'use strict';
const fs = require('fs');
const path = require('path');
const { byId, targetPath } = require('./platforms');
const tpl = require('./skill-template');
const { ensureDir, exists } = require('./paths');

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function readUtf8(p) {
  try { return fs.readFileSync(p).toString('utf8').replace(/^\uFEFF/, ''); } catch { return ''; }
}
function writeUtf8(p, text) { fs.writeFileSync(p, '\uFEFF' + text.replace(/^\uFEFF/, ''), 'utf8'); }

function backupFile(target) {
  if (!exists(target)) return null;
  const bakDir = path.join(path.dirname(target), '.agent-vault-backup');
  ensureDir(bakDir);
  const bak = path.join(bakDir, `${path.basename(target)}.${stamp()}.bak`);
  fs.copyFileSync(target, bak);
  return bak;
}

/*
 * 统一注入入口（新）。
 * opts: {platformId, mode, target, archiveRoot, projectPath, source}
 *   mode='skill'       独立 skill 文件：整份写入（有原文件先备份）
 *   mode='instruction' 指令文件：标记块 upsert，保留用户原有内容
 */
function injectAt(opts) {
  const { platformId, mode, target, archiveRoot } = opts;
  if (!target) throw new Error('注入目标不能为空');
  ensureDir(path.dirname(target));

  if (mode === 'instruction') {
    const existing = readUtf8(target);
    const hadBlock = tpl.hasBlock(existing);
    const backup = hadBlock ? null : backupFile(target);
    const block = tpl.renderBlock(platformId, archiveRoot);
    writeUtf8(target, tpl.upsertBlock(existing, block));
    return {
      id: `${platformId}|${mode}|${target}|${opts.source || ''}`,
      platformId, mode, target, archiveRoot, backup, hadBlock,
      projectPath: opts.projectPath || null, source: opts.source || null,
      injectedAt: new Date().toISOString()
    };
  }

  const backup = backupFile(target);
  fs.writeFileSync(target, tpl.render(platformId, archiveRoot), 'utf8');
  return {
    id: `${platformId}|${mode}|${target}|${opts.source || ''}`,
    platformId, mode, target, archiveRoot, backup, hadBlock: false,
    projectPath: opts.projectPath || null, source: opts.source || null,
    injectedAt: new Date().toISOString()
  };
}

function removeAt(record) {
  if (!record || !record.target) return false;
  if (record.mode === 'instruction') {
    if (!exists(record.target)) return false;
    const { text, removed } = tpl.stripBlock(readUtf8(record.target));
    if (removed) writeUtf8(record.target, text);
    return removed;
  }
  if (exists(record.target)) fs.unlinkSync(record.target);
  if (record.backup && exists(record.backup)) { fs.copyFileSync(record.backup, record.target); return true; }
  return false;
}

// 旧接口保留（旧配置里的记录仍可移除）
function inject(platformId, scope, projectPath, archiveRoot, appDir) {
  const platform = byId(platformId);
  if (!platform) throw new Error('未知平台: ' + platformId);
  if (scope === 'project' && !projectPath) throw new Error('项目级注入需要项目路径');
  const target = targetPath(platform, scope, projectPath);
  return injectAt({ platformId, mode: 'skill', target, archiveRoot, projectPath, source: scope });
}
function remove(record) {
  if (record && record.mode) return removeAt(record);
  return removeAt(Object.assign({}, record, { mode: 'skill' }));
}

module.exports = { injectAt, removeAt, inject, remove, backupFile, readUtf8, writeUtf8 };
