'use strict';
/*
 * 界面语言检测：auto 时按系统语言判断中文/英文。
 * 优先级：显式偏好（zh/en） > 系统 locale > 默认英文。
 */
const os = require('os');

function normalize(lang) {
  const s = String(lang || '').toLowerCase().replace(/_/g, '-');
  if (/^zh/.test(s)) return 'zh';
  if (/^en/.test(s)) return 'en';
  return '';
}

// 收集所有可能的系统语言线索，取第一个能识别的
function systemLanguage() {
  const candidates = [];
  if (process.env.AGENTVAULT_LANG) candidates.push(process.env.AGENTVAULT_LANG);
  if (typeof appLocale === 'function') candidates.push(appLocale());
  for (const k of ['LC_ALL', 'LC_MESSAGES', 'LANG', 'LANGUAGE']) if (process.env[k]) candidates.push(process.env[k]);
  candidates.push(os.locale && os.locale());
  for (const c of candidates) {
    const n = normalize(c);
    if (n) return n;
  }
  return 'en';
}

// Electron 的 app.getLocale() 延迟注入，避免本模块强依赖 electron（CLI/MCP 也能用）
let _appLocale = null;
function appLocale() { return _appLocale ? _appLocale() : ''; }
function setAppLocaleGetter(fn) { _appLocale = typeof fn === 'function' ? fn : null; }

// 解析最终语言：pref 为 zh/en/auto/空
function resolve(pref) {
  const p = normalize(pref);
  if (p === 'zh' || p === 'en') return p;
  return systemLanguage();
}

module.exports = { normalize, systemLanguage, resolve, setAppLocaleGetter };
