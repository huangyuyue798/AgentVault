'use strict';
/*
 * 封面生成封装：调用 src/core/cover_gen.py。
 * 默认 procedural（程序化，离线可用）；配置好 DreamLite 后可切 dreamlite（AI 生成）。
 */
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const archive = require('./archive');

function scriptPath() {
  return path.join(__dirname, 'cover_gen.py');
}

function runPython(args, pythonBin, timeoutMs) {
  return new Promise((resolve, reject) => {
    const py = pythonBin || 'python';
    execFile(py, [scriptPath(), ...args], {
      maxBuffer: 4 * 1024 * 1024,
      timeout: timeoutMs || (args[0] === 'dreamlite' ? 900000 : 30000),
      env: Object.assign({}, process.env, { PYTHONIOENCODING: 'utf-8' })
    }, (err, stdout, stderr) => {
      const text = (stdout || '').trim();
      let parsed = null;
      try { parsed = JSON.parse(text.split('\n').find(l => l.trim().startsWith('{')) || text); } catch {}
      if (parsed && parsed.ok) return resolve(parsed);
      if (err) return reject(new Error(parsed && parsed.error ? parsed.error : (stderr || err.message).slice(-1200)));
      reject(new Error(parsed && parsed.error ? parsed.error : '封面生成失败：' + text.slice(-800)));
    });
  });
}

async function generate(root, rel, opts) {
  const out = archive.coverPath(root, rel);
  const title = opts.title || path.basename(rel);
  const date = opts.date || '';
  const kind = opts.kind || 'artifact';
  const mode = opts.mode || 'procedural';

  if (mode === 'dreamlite') {
    const cfg = opts.dreamlite || {};
    const args = ['dreamlite', '--prompt', opts.prompt || buildPrompt(title, kind),
      '--out', out,
      '--dreamlite-dir', cfg.repo || '',
      '--python', cfg.python || 'python',
      '--model-id', cfg.modelId || 'models/DreamLite-mobile',
      '--infer', cfg.infer || '',
      '--device', cfg.device || 'cpu',
      '--steps', String(cfg.steps || 4)];
    if (cfg.width) args.push('--width', String(cfg.width));
    if (cfg.height) args.push('--height', String(cfg.height));
    return runPython(args, cfg.python || 'python', cfg.timeout || 900000);
  }

  const args = ['procedural', '--title', title, '--kind', kind, '--date', date, '--out', out];
  return runPython(args, opts.python || 'python', 30000);
}

function buildPrompt(title, kind) {
  const clean = String(title).replace(/\.[^.]+$/, '').slice(0, 60);
  return `A elegant minimalist book cover for "${clean}", ${kind === 'memory' ? 'warm nostalgic memory theme' : 'modern professional document theme'}, flat design, soft gradient, no text`;
}

// 环境自检：Python / Pillow / DreamLite 仓库 / 推理脚本 / 权重目录
function checkEnv(dreamlite) {
  const { execFileSync } = require('child_process');
  const result = { python: false, pillow: false, dreamlite: false, infer: false, weights: false, detail: {} };
  const py = (dreamlite && dreamlite.python) || 'python';
  try {
    const v = execFileSync(py, ['-c', 'import sys;print(sys.version.split()[0])'], { encoding: 'utf8', timeout: 10000 }).trim();
    result.python = true; result.detail.pythonVersion = v;
  } catch (e) { result.detail.pythonError = e.message.slice(-300); }
  if (result.python) {
    try {
      const v = execFileSync(py, ['-c', 'import PIL;print(PIL.__version__)'], { encoding: 'utf8', timeout: 10000 }).trim();
      result.pillow = true; result.detail.pillowVersion = v;
    } catch (e) { result.detail.pillowError = e.message.slice(-300); }
  }
  const repo = dreamlite && dreamlite.repo;
  if (repo) {
    result.dreamlite = fs.existsSync(repo);
    const infer = path.join(repo, dreamlite.infer || 'infer_mobile.py');
    result.infer = fs.existsSync(infer);
    const model = path.join(repo, dreamlite.modelId || 'models/DreamLite-mobile');
    result.weights = fs.existsSync(model);
    result.detail.modelPath = model;
  }
  return result;
}

function coverUrl(root, rel) {
  return 'file:///' + archive.coverPath(root, rel).replace(/\\/g, '/');
}

module.exports = { generate, checkEnv, buildPrompt, coverUrl, scriptPath };
