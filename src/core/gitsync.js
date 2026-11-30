'use strict';
/*
 * Git 同步：把归档目录当作 git 仓库，提供 init/status/commit/pull/push。
 * 用 child_process.execFile 调用本机 git，不依赖第三方库；带超时与输出截断。
 */
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

function run(root, args, timeout) {
  return new Promise((resolve) => {
    execFile('git', args, {
      cwd: root,
      windowsHide: true,
      timeout: timeout || 30000,
      maxBuffer: 1024 * 1024,
      env: Object.assign({}, process.env, { GIT_TERMINAL_PROMPT: '0' })
    }, (err, stdout, stderr) => {
      const out = String(stdout || '').trim();
      const er = String(stderr || '').trim();
      resolve({ ok: !err, code: err ? (err.code || 1) : 0, out: out.slice(-4000), err: er.slice(-2000), args });
    });
  });
}

// 检测本机 git 是否可用（区分「没装 git」与「目录不是仓库」）
async function gitAvailable(root) {
  const r = await run(root, ['--version'], 8000);
  return { ok: r.ok, version: r.out, error: r.ok ? '' : (r.err || '未找到 git 命令') };
}

async function isRepo(root) {
  const r = await run(root, ['rev-parse', '--is-inside-work-tree'], 8000);
  return r.ok && /true/i.test(r.out);
}

async function status(root) {
  const env = await gitAvailable(root);
  if (!env.ok) return { repo: false, git: false, gitError: env.error, branch: '', files: [], filesCount: 0, remotes: [] };
  const repo = await isRepo(root);
  if (!repo) return { repo: false, git: true, gitVersion: env.version, branch: '', files: [], filesCount: 0, remotes: [] };
  const s = await run(root, ['status', '--short', '--untracked-files=normal'], 12000);
  const b = await run(root, ['branch', '--show-current'], 8000);
  const rem = await run(root, ['remote', '-v'], 8000);
  const files = s.out ? s.out.split(/\r?\n/).filter(Boolean).slice(0, 200) : [];
  const remotes = rem.out ? rem.out.split(/\r?\n/).filter(Boolean) : [];
  return { repo: true, git: true, gitVersion: env.version, branch: b.out || '(detached)', files, filesCount: files.length, remotes };
}

async function init(root) {
  const r = await run(root, ['init'], 15000);
  if (!r.ok) return r;
  // 让新仓库能直接 commit（仅本仓库范围）
  await run(root, ['config', 'user.email', 'agentvault@local'], 8000);
  await run(root, ['config', 'user.name', 'AgentVault'], 8000);
  return r;
}

async function commit(root, message) {
  const msg = String(message || '').trim() || ('AgentVault 归档 ' + new Date().toISOString().slice(0, 19).replace('T', ' '));
  await run(root, ['add', '-A'], 30000);
  const r = await run(root, ['commit', '-m', msg], 60000);
  // 没有变更时 git 返回非 0，但属正常情况
  if (!r.ok && /nothing to commit|没有要提交的/.test(r.out + r.err)) return { ok: true, nothing: true, out: '没有新的变更需要提交' };
  return r;
}

async function addRemote(root, url) {
  const u = String(url || '').trim();
  if (!u) throw new Error('远程地址不能为空');
  const check = await run(root, ['remote', 'get-url', 'origin'], 8000);
  if (check.ok) return await run(root, ['remote', 'set-url', 'origin', u], 8000);
  return await run(root, ['remote', 'add', 'origin', u], 8000);
}

async function pull(root) {
  const s = await status(root);
  if (!s.remotes.length) return { ok: false, err: '尚未配置远程仓库' };
  const r = await run(root, ['pull', '--rebase', 'origin', s.branch || 'main'], 90000);
  if (!r.ok) {
    const r2 = await run(root, ['pull', '--rebase', 'origin', 'master'], 90000);
    if (r2.ok) return r2;
    return r;
  }
  return r;
}

async function push(root) {
  const s = await status(root);
  if (!s.remotes.length) return { ok: false, err: '尚未配置远程仓库' };
  return await run(root, ['push', '-u', 'origin', s.branch || 'main'], 90000);
}

async function sync(root, message) {
  const c = await commit(root, message);
  if (!c.ok) return { ok: false, stage: 'commit', err: c.err || c.out };
  const p = await pull(root);
  if (!p.ok) return { ok: false, stage: 'pull', commit: c, err: p.err || p.out };
  const u = await push(root);
  if (!u.ok) return { ok: false, stage: 'push', commit: c, pull: p, err: u.err || u.out };
  return { ok: true, commit: c, pull: p, push: u };
}

module.exports = { run, gitAvailable, isRepo, status, init, commit, addRemote, pull, push, sync };
