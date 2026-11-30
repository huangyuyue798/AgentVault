'use strict';
// 启动错误可见化：任何初始化异常都直接显示在界面上，不再静默变成"所有按钮点不动"
function showBootError(msg) {
  try {
    var box = document.getElementById('bootError');
    if (box) { box.style.display = 'block'; box.textContent = msg; }
  } catch (_) {}
}
window.addEventListener('error', function (e) {
  const _t = (window.AVI18n && window.AVI18n.t) || (k => k);
  showBootError(_t('boot.loadError') + (e && e.message ? e.message : _t('boot.unknown')) + ' @ ' + (e && e.filename ? e.filename.split('/').pop() : '?') + ':' + (e && e.lineno || '?'));
});
window.addEventListener('unhandledrejection', function (e) {
  const _t = (window.AVI18n && window.AVI18n.t) || (k => k);
  var r = e && e.reason;
  showBootError(_t('boot.backendError') + ((r && (r.message || r.error)) || String(r || _t('boot.unknown'))));
});
const $ = (id) => document.getElementById(id);
// 依赖兜底：即使某个脚本未就绪，也不让整个 renderer 在顶层崩溃
const I18N = window.AVI18n || { t: function (k) { return k; }, setLang: function () {}, getLang: function () { return 'zh'; }, DICT: {} };
const { t, setLang, getLang } = I18N;
const NO_BACKEND = new Proxy({}, { get: () => () => Promise.resolve({ ok: false, error: I18N.t('boot.noBackend') }) });
const api = window.vault || NO_BACKEND;
// 事件绑定隔离：单个元素缺失不再中断后续所有绑定
function bind(id, evt, fn) {
  try { const el = $(id); if (el) el[evt] = fn; else console.warn('[bind] missing element #' + id); }
  catch (e) { console.error('[bind] failed #' + id, e); showBootError('按钮绑定失败：#' + id); }
}
function bindAll(sel, evt, fn) {
  try { document.querySelectorAll(sel).forEach(el => { el[evt] = fn; }); }
  catch (e) { console.error('[bindAll] failed ' + sel, e); }
}
let STATE = null, PLATFORMS = [], INJECTIONS = {}, PROJECT_PATH = '', DISCOVERY = null;
let LIB = null, LIB_FILTER = 'all', LIB_SEARCH = '', COVER_CONFIG = null, COVER_ENV = null;
let MEM_SOURCES = [];
let EDITOR = { rel: '', original: '', dirty: false, mode: 'split' };
let BROWSE = { rel: '', crumbs: [{ name: '资料库', rel: '' }], items: [] }; // 面包屑根名在 applyLanguage 中刷新
let SEARCH_RESULTS = [], CMD_ITEMS = [], CMD_INDEX = 0;
let DOC_SUMMARIES = {};
let CLI = { history: [], idx: -1, prevView: 'overview' };

const PLATFORM_CN = {
  'claude-code': 'Claude Code', 'cursor': 'Cursor', 'workbuddy': 'WorkBuddy', 'codex': 'Codex',
  'pi': 'Pi', 'dsh': 'DSH', 'qcode': 'Qcode / Qoder', 'opencode': 'OpenCode', 'zcode': 'ZCode'
};
const PLATFORM_COLOR = {
  'claude-code': '#D97757', 'cursor': '#1D9E75', 'workbuddy': '#5B6BF5', 'codex': '#10A37F',
  'pi': '#8B5CF6', 'dsh': '#0EA5E9', 'qcode': '#F59E0B', 'opencode': '#14B8A6', 'zcode': '#EC4899'
};
const PLATFORM_ORDER = ['claude-code','workbuddy','cursor','codex','pi','dsh','qcode','opencode','zcode'];

function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function fmtSize(n) { if (!n) return (getLang()==='zh'?'0 字节':'0 B'); const u=getLang()==='zh'?' 字节':' B'; return n < 1024 ? n + u : n < 1048576 ? (n/1024).toFixed(1) + ' KB' : (n/1048576).toFixed(1) + ' MB'; }
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('show'), 2800); }
function unwrap(r) { if (!r) return null; if (!r.ok) { toast(t('common.error') + r.error); return null; } return r.data; }

// 界面语言：applyLanguage 把 data-i18n 应用到 DOM，并刷新由 JS 生成的文案
function applyLanguage(lang) {
  setLang(lang);
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  document.title = t('app.title');
  document.querySelectorAll('[data-i18n]').forEach(el => {
    let vars;
    try { if (el.dataset.vars) vars = JSON.parse(el.dataset.vars); } catch (_) {}
    el.textContent = t(el.dataset.i18n, vars);
  });
  document.querySelectorAll('[data-i18n-ph]').forEach(el => { el.placeholder = t(el.dataset.i18nPh); });
  document.querySelectorAll('[data-i18n-title]').forEach(el => { el.title = t(el.dataset.i18nTitle); });
  document.querySelectorAll('[data-i18n-html]').forEach(el => { el.innerHTML = t(el.dataset.i18nHtml); });
  document.querySelectorAll('[data-goto]').forEach(a => a.onclick = (e) => { e.preventDefault(); switchView(a.dataset.goto); });
  // 命令面板词条按当前语言重建
  refreshDynamicTexts();
  if (STATE) {
    $('langInfo').textContent = t('set.langCurrent', {
      n: ({ auto: t('set.langAuto'), zh: t('set.langZh'), en: t('set.langEn') })[STATE.languagePref || 'auto'],
      s: STATE.systemLanguage === 'zh' ? t('set.langZh') : t('set.langEn')
    });
    const sel = $('languageSelect');
    if (sel) {
      const pref = ['auto', 'zh', 'en'].includes(STATE.languagePref) ? STATE.languagePref : 'auto';
      sel.value = pref;
    }
  }
}

async function chooseLanguage(pref) {
  const r = unwrap(await api.setLanguage(pref));
  if (!r) return;
  STATE = Object.assign({}, STATE || {}, { languagePref: r.pref, language: r.language, systemLanguage: r.system });
  applyLanguage(r.language);
  toast(t('set.langChanged') + ' / ' + (r.language === 'zh' ? '中文' : 'English'));
}

// 由 JS 动态生成、需要随语言刷新的文案集中在这里
function refreshDynamicTexts() {
  // 这类 JS 生成/语言切换偶发漏刷的节点，显式兜底刷新
  const aboutTitle = $('aboutTitle');
  if (aboutTitle) aboutTitle.textContent = t('set.aboutTitle');
  if (STATE && $('cliInfo').textContent) {
    const root = (STATE.archive && STATE.archive.root) || '';
    $('cliInfo').textContent = t('cli.info', { r: root });
  }
  if (!$('memIntro')) return;
  $('memIntro').innerHTML = t('mem.intro1') + ' <b>' + t('mem.intro2') + '</b> ' + t('mem.intro3') + ' <b>' + t('mem.intro4') + '</b>' + t('mem.intro5');
}

// 主题
function applyTheme(theme) {
  document.body.dataset.theme = theme;
  document.querySelectorAll('.theme-card').forEach(c => c.classList.toggle('active', c.dataset.theme === theme));
}
async function chooseTheme(theme) {
  const r = unwrap(await api.setTheme(theme));
  if (r) { applyTheme(r); toast((getLang()==='zh'?'主题已切换：':'Theme: ') + t('set.'+r)); }
}

// 窗口控制
async function initWindowButtons() {
  $('btnWinMin').onclick = () => api.winMinimize();
  $('btnWinMax').onclick = () => api.winMaximize();
  $('btnWinClose').onclick = () => api.winClose();
}

// ---------- CLI 模式 ----------
function cliAppend(text, cls) {
  const out = $('cliOutput');
  const line = document.createElement('div');
  line.className = 'cli-line' + (cls ? ' ' + cls : '');
  line.textContent = text;
  out.appendChild(line);
  out.scrollTop = out.scrollHeight;
}

function cliCurrentView() {
  const views = ['overview','inject','archive','search','timeline','editor','settings','cli'];
  return views.find(v => !$('view-' + v).classList.contains('hidden')) || 'overview';
}

function openCliMode() {
  CLI.prevView = cliCurrentView();
  if (CLI.prevView === 'cli') CLI.prevView = 'overview';
  switchView('cli');
  $('btnCliMode').classList.add('active');
  if (!$('cliOutput').dataset.ready) {
    cliAppend(t('cli.welcome'), 'cli-dim');
    $('cliOutput').dataset.ready = '1';
  }
  setTimeout(() => $('cliInput').focus(), 50);
}

function closeCliMode() {
  $('btnCliMode').classList.remove('active');
  cliHideQuick();
  switchView(CLI.prevView || 'overview');
}

async function cliLoadInfo() {
  const r = unwrap(await api.cliInfo()); if (!r) return;
  $('cliInfo').textContent = t('cli.info', { r: r.root });
  renderCliQuick(r.commands || []);
  CLI.commands = r.commands || [];
}

function renderCliQuick(commands) {
  const box = $('cliQuick');
  if (box.dataset.built === '1') return;
  const hint = document.createElement('div');
  hint.className = 'cli-quick-hint';
  hint.textContent = t('cli.quickHint');
  box.appendChild(hint);
  for (const c of commands) {
    const b = document.createElement('button');
    b.className = 'cli-chip';
    b.textContent = c;
    b.onclick = () => { const cmd = c.split(' ')[0]; $('cliInput').value = cmd; $('cliInput').focus(); };
    box.appendChild(b);
  }
  box.dataset.built = '1';
}

function cliToggleQuick() {
  const box = $('cliQuick');
  box.classList.toggle('hidden');
  if (!box.classList.contains('hidden')) $('cliInput').blur();
}

function cliHideQuick() { $('cliQuick').classList.add('hidden'); }

async function runCliCommand(line) {
  const cmd = String(line || '').trim();
  if (!cmd) return;
  if (/^(exit|quit|q)$/i.test(cmd)) { cliAppend(t('cli.exit'), 'cli-dim'); closeCliMode(); return; }
  if (/^(clear|cls)$/i.test(cmd)) { $('cliOutput').innerHTML = ''; return; }
  CLI.history.push(cmd); CLI.idx = CLI.history.length;
  cliAppend('av> ' + cmd, 'cli-cmd');
  const r = unwrap(await api.cliExec(cmd));
  if (!r) return;
  if (r.out) cliAppend(r.out.replace(/\x1b\[[0-9;]*m/g, ''));
  if (r.err) cliAppend(r.err.replace(/\x1b\[[0-9;]*m/g, ''), 'cli-err');
  if (!r.out && !r.err) cliAppend('(' + (getLang() === 'zh' ? '无输出' : 'no output') + ')', 'cli-dim');
  $('cliOutput').scrollTop = $('cliOutput').scrollHeight;
}

function switchView(v) {
  document.querySelectorAll('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.view === v));
  ['overview','inject','archive','search','timeline','editor','settings','cli'].forEach(x => $('view-'+x).classList.toggle('hidden', x !== v));
  // 统一维护 CLI 按钮状态：切到别的视图就退出 CLI 模式，避免残留高亮/状态
  if (v === 'cli') $('btnCliMode').classList.add('active');
  else { $('btnCliMode').classList.remove('active'); $('cliQuick').classList.add('hidden'); }
  $('viewTitle').textContent = t(v === 'cli' ? 'cli.title' : 'title.' + v);
  $('viewSub').textContent = v === 'cli' ? '' : t('sub.' + v);
  api.state().then(r => { const d = unwrap(r); if (d) STATE = d; });
  if (v === 'inject') { loadPlatforms(); if (DISCOVERY) renderDiscovery(); }
  if (v === 'archive') loadLibrary();
  if (v === 'search') { setTimeout(() => $('globalSearchInput').focus(), 50); }
  // 时间线：等视图从 hidden 切出、布局稳定后再加载，否则画布尺寸为 0 导致图形不可见
  // 直接加载，不依赖 requestAnimationFrame（后台/节流时不触发会导致空白需手动刷新）
  if (v === 'timeline') refreshTimelineCurrent();
  if (v === 'editor') loadEditorFiles();
  if (v === 'settings') { fillSettings().then(loadCoverConfig); loadGitStatus(); }
  if (v === 'cli') cliLoadInfo();
}

// 首页「每日产出」波动图（近 14 天，SVG 面积图）
async function loadPulseChart() {
  const box = $('pulseChart');
  if (!box) return;
  let d = unwrap(await api.timeline({ limit: 14 }));
  if (!d) return;
  // 按最近 14 天补齐 0 值
  const counts = new Map();
  for (const day of d.days || []) counts.set(day.date, day.count);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const series = [];
  for (let i = 13; i >= 0; i--) {
    const dt = new Date(today.getTime() - i * 86400000);
    const key = [dt.getFullYear(), String(dt.getMonth() + 1).padStart(2, '0'), String(dt.getDate()).padStart(2, '0')].join('-');
    series.push({ date: key, count: counts.get(key) || 0, label: (dt.getMonth() + 1) + '/' + dt.getDate() });
  }
  const peak = Math.max(1, ...series.map(s => s.count));
  const total = series.reduce((a, s) => a + s.count, 0);
  $('pulseStat').textContent = t('pulse.stat', { d: series.length, f: total, p: peak });
  if (!total) { box.innerHTML = '<div class="pulse-empty">' + t('pulse.empty') + '</div>'; return; }

  const W = 1000, H = 130, padL = 6, padR = 6, padT = 12, padB = 22;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const x = i => padL + (series.length === 1 ? plotW / 2 : i * plotW / (series.length - 1));
  const y = v => padT + plotH - (v / peak) * plotH;
  const pts = series.map((s, i) => [x(i), y(s.count)]);
  // Catmull-Rom → 三次贝塞尔，生成平滑波浪曲线（张力 0.5 更圆润）
  function smoothPath(points) {
    if (points.length < 2) return points.length ? `M ${points[0][0]} ${points[0][1]}` : '';
    const T = 0.5;
    let d = `M ${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)}`;
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[i - 1] || points[i];
      const p1 = points[i];
      const p2 = points[i + 1];
      const p3 = points[i + 2] || p2;
      const c1x = p1[0] + (p2[0] - p0[0]) * T / 3;
      const c1y = p1[1] + (p2[1] - p0[1]) * T / 3;
      const c2x = p2[0] - (p3[0] - p1[0]) * T / 3;
      const c2y = p2[1] - (p3[1] - p1[1]) * T / 3;
      d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
    }
    return d;
  }
  const line = smoothPath(pts);
  const area = line + ` L ${x(series.length - 1).toFixed(1)} ${padT + plotH} L ${x(0).toFixed(1)} ${padT + plotH} Z`;
  const accent = getComputedStyle(document.body).getPropertyValue('--accent').trim() || '#3b6fd4';
  const accent2 = accent + '66';

  let svg = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" class="pulse-svg">`;
  svg += `<defs>
    <linearGradient id="pulseGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${accent}" stop-opacity="0.38"/><stop offset="60%" stop-color="${accent}" stop-opacity="0.10"/><stop offset="100%" stop-color="${accent}" stop-opacity="0"/></linearGradient>
    <linearGradient id="pulseStroke" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="${accent2}"/><stop offset="35%" stop-color="${accent}"/><stop offset="100%" stop-color="${accent}"/></linearGradient>
    <filter id="pulseGlow" x="-20%" y="-40%" width="140%" height="180%"><feGaussianBlur stdDeviation="3.5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  </defs>`;
  // 柔和基线
  svg += `<line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" stroke="var(--line)" stroke-width="1" stroke-dasharray="4 5"/>`;
  svg += `<path d="${area}" fill="url(#pulseGrad)"/>`;
  // 底层柔光 + 上层清晰曲线
  svg += `<path d="${line}" fill="none" stroke="${accent}" stroke-width="6" stroke-opacity="0.18" filter="url(#pulseGlow)" vector-effect="non-scaling-stroke"/>`;
  svg += `<path d="${line}" fill="none" stroke="url(#pulseStroke)" stroke-width="2.6" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`;
  series.forEach((s, i) => {
    const [px, py] = pts[i];
    const isPeak = s.count === peak && s.count > 0;
    if (s.count > 0) {
      svg += `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${isPeak ? 5 : 3.2}" fill="${accent}" stroke="var(--surface)" stroke-width="1.6"><title>${s.date}：${s.count}</title></circle>`;
      if (isPeak) svg += `<text x="${px.toFixed(1)}" y="${(py - 10).toFixed(1)}" fill="${accent}" font-size="12" text-anchor="middle" font-weight="600">${s.count}</text>`;
    } else {
      svg += `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="2" fill="var(--muted2)" fill-opacity="0.5"><title>${s.date}：0</title></circle>`;
    }
    if (i % 3 === 0 || i === series.length - 1) svg += `<text x="${px.toFixed(1)}" y="${H - 5}" fill="var(--muted2)" font-size="10" text-anchor="middle">${s.label}</text>`;
  });
  svg += '</svg>';
  box.innerHTML = svg;
}

async function refreshAll() {
  const d = unwrap(await api.state()); if (!d) return; STATE = d;
  applyTheme(d.theme || 'classic');
  applyLanguage(d.language || 'en');
  const s = unwrap(await api.platforms(PROJECT_PATH)); PLATFORMS = s || [];
  $('statOs').textContent = d.osLabel;
  $('statFiles').textContent = d.archive.count;
  $('statFilesSub').textContent = d.archive.artifactCount + ' ' + t('lib.artifact') + ' · ' + d.archive.memoryCount + ' ' + t('lib.memory');
  $('statRoot').textContent = d.archiveRoot;
  $('statRootTag').textContent = d.isDefaultRoot ? t('stat.rootDefault') : t('stat.rootCustom');
  $('osBadge').textContent = d.osLabel;
  INJECTIONS = d.injections || INJECTIONS;
  const count = Object.values(INJECTIONS).reduce((a, l) => a + (l ? l.length : 0), 0);
  $('statInject').textContent = count;
  loadPulseChart();
}

// ---------- 全局搜索注入 ----------
async function runDiscovery() {
  const btn = $('btnDiscover'); btn.disabled = true; btn.textContent = t('disc.scanning');
  const d = unwrap(await api.discover()); btn.disabled = false; btn.textContent = t('disc.rescan');
  if (!d) return;
  DISCOVERY = d;
  const total = Object.values(d.platforms).reduce((a, h) => a + h.length, 0);
  $('discoverMeta').classList.remove('hidden');
  $('discoverMeta').textContent = t('found', { n: total }) + ' | ' + d.candidateCount + ' paths, ' + d.drives.length + ' drives';
  renderDiscovery();
  toast(total ? t('found', { n: total }) : t('foundNone'));
}

function renderDiscovery() {
  const box = $('discoverList');
  if (!DISCOVERY) return;
  const order = PLATFORM_ORDER;
  let html = '';
  for (const pid of order) {
    const hits = DISCOVERY.platforms[pid] || [];
    html += `<div class="disc-group"><div class="disc-group-head">
      <span class="dot" style="background:${PLATFORM_COLOR[pid]||'#888'}"></span>
      <b>${esc(PLATFORM_CN[pid]||pid)}</b><span class="disc-count">${hits.length + (getLang()==='zh'?' 处':'')}</span></div>`;
    if (!hits.length) {
      html += `<div class="disc-hit"><div class="disc-src">${t('noPlatform')}</div></div>`;
    }
    for (const [hi, hit] of hits.entries()) {
      html += `<div class="disc-hit"><div class="disc-root">
        <input type="checkbox" class="disc-check" data-pid="${pid}" data-hi="${hi}">
        <span class="path">${esc(hit.root)}</span>
        <span class="disc-src">${t('from')}${esc(hit.label)}</span>
      </div><div class="disc-targets">`;
      for (const [ti, t] of hit.targets.entries()) {
        html += `<label class="disc-target">
          <input type="checkbox" class="tgt-check" data-pid="${pid}" data-hi="${hi}" data-idx="${ti}">
          <span class="tpath">${esc(t.desc)}：${esc(t.target)}</span>
          ${t.injected ? '<span class="done-tag">' + t('doneTag') + '</span>' : ''}
        </label>`;
      }
      html += `</div></div>`;
    }
    html += `</div>`;
  }
  box.innerHTML = html;
  updateBatchButton();
}

function updateBatchButton() {
  const any = !!document.querySelector('.disc-check:checked, .tgt-check:checked');
  $('btnInjectSelected').disabled = !any;
}

async function injectSelected() {
  const specs = [];
  for (const pid of Object.keys(DISCOVERY.platforms)) {
    (DISCOVERY.platforms[pid] || []).forEach((hit, hi) => {
      const hitChecked = !!document.querySelector(`.disc-check[data-pid="${pid}"][data-hi="${hi}"]:checked`);
      hit.targets.forEach((t, ti) => {
        const checked = hitChecked || !!document.querySelector(`.tgt-check[data-pid="${pid}"][data-hi="${hi}"][data-idx="${ti}"]:checked`);
        if (checked) specs.push({ platformId: pid, mode: t.mode, target: t.target, source: t.source });
      });
    });
  }
  if (!specs.length) { toast(t('selectFirst')); return; }
  const r = unwrap(await api.injectBatch(specs));
  if (!r) return;
  toast(t('found', { n: r.done.length }) + (r.errors.length ? ' (' + r.errors.length + ' errors)' : ''));
  await refreshAll();
  await runDiscovery();
  renderInjections();
}

// ---------- 固定路径平台列表 ----------
function loadPlatforms() {
  const box = $('platformList');
  box.innerHTML = PLATFORMS.map(p => {
    const injectedHere = (INJECTIONS[p.id] || []);
    const scopeLabel = injectedHere.length ? t('injectedCount', { n: injectedHere.length }) : (p.detected ? t('detected') : t('notDetected'));
    return `<div class="platform">
      <div class="platform-top"><span class="dot" style="background:${p.color}"></span><span class="platform-name">${esc(p.name)}</span><span class="status ${p.detected?'':'off'}">● ${scopeLabel}</span></div>
      <div class="platform-note">${esc(getLang()==='en' && p.noteEn ? p.noteEn : p.note)}</div>
      <div class="platform-target">${t('userTarget')}${esc(p.userTarget)}<br>${p.projectTarget ? t('projectTarget') + esc(p.projectTarget) : t('noProjectTarget')}</div>
      <div class="scope-row">
        <label><input type="radio" name="scope-${p.id}" value="user" checked>${t('userLevel')}</label>
        <label><input type="radio" name="scope-${p.id}" value="project" ${p.projectTarget?'':'disabled'}>${t('projectLevel')}</label>
      </div>
      <div class="platform-actions">
        <button class="btn" data-act="preview" data-id="${p.id}">${t('fixed.preview')}</button>
        <button class="btn primary" data-act="inject" data-id="${p.id}">${t('fixed.inject')}</button>
      </div>
    </div>`;
  }).join('') || '<div class="empty">' + (getLang()==='zh'?'暂无平台信息':'No platform info') + '</div>';
}

function renderInjections() {
  const box = $('injectionList'); const rows = [];
  for (const [pid, list] of Object.entries(INJECTIONS || {})) {
    for (const rec of list) rows.push({ pid, rec });
  }
  box.innerHTML = rows.length ? rows.map(({pid,rec}) => `<div class="inj-item">
    <span class="dot" style="background:${PLATFORM_COLOR[pid]||'#888'}"></span>
    <div class="grow">
      <div class="name">${esc(PLATFORM_CN[pid]||pid)} · ${rec.mode==='instruction'?(getLang()==='zh'?'指令标记块':'Instruction block'):(getLang()==='zh'?'技能文件':'Skill file')}</div>
      <div class="meta">${esc(rec.target)}</div>
    </div>
    <span class="tag">${new Date(rec.injectedAt).toLocaleString()}</span>
    <button class="btn danger" data-remove-pid="${pid}" data-remove-id="${esc(rec.id)}">${t('common.close')}</button>
  </div>`).join('') : '<div class="empty">' + t('injected.empty') + '</div>';
}

// ---------- 图书馆（可下钻）----------
async function loadLibrary(rel) {
  const target = rel === undefined ? BROWSE.rel : (rel || '');
  const d = unwrap(await api.browse(target)); if (!d) return;
  BROWSE = { rel: d.rel, crumbs: d.crumbs, items: d.items };
  // 顶层统计仍用 scan（供下拉等复用）
  const sc = unwrap(await api.scan()); if (sc) LIB = sc;
  const atRoot = !BROWSE.rel;
  $('librarySub').textContent = atRoot
    ? t('lib.hint', { n: sc ? sc.count : 0 })
    : t('lib.hint2', { p: BROWSE.rel.replace(/\\/g, ' / '), n: d.count });
  renderBreadcrumbs();
  renderLibrary();
  loadDocSummaries();
}

// 异步加载文档摘要/标签；以文件 mtime 作为缓存键，编辑保存后自动重算
async function loadDocSummaries(force) {
  const current = {};
  for (const it of BROWSE.items) if (!it.isDir) current[it.rel] = it.mtime || '';
  const stale = force || Object.keys(DOC_SUMMARIES).length === 0 ||
    Object.keys(current).some(rel => DOC_SUMMARIES[rel] && DOC_SUMMARIES[rel]._mtime !== current[rel]);
  if (!stale) { renderLibrary(); return; }
  const r = unwrap(await api.analyzeAll(200));
  if (!r) return;
  const fresh = {};
  for (const d of r.docs) fresh[d.rel] = Object.assign({}, d, { _mtime: d.mtime || current[d.rel] || '' });
  if (force) { DOC_SUMMARIES = fresh; }
  else { Object.assign(DOC_SUMMARIES, fresh); }
  renderLibrary();
}

function renderBreadcrumbs() {
  const box = $('crumbs');
  box.innerHTML = BROWSE.crumbs.map((c, i) => {
    const last = i === BROWSE.crumbs.length - 1;
    const name = (i === 0 && c.name === '资料库') ? (getLang() === 'zh' ? '资料库' : 'Library') : c.name;
    return `${i > 0 ? '<span class="crumbs-sep">›</span>' : ''}<button class="crumb ${last ? 'current' : ''}" data-rel="${esc(c.rel)}">${esc(name)}</button>`;
  }).join('');
  $('btnCrumbBack').disabled = !BROWSE.rel;
  $('crumbsCount').textContent = t('lib.items', { n: BROWSE.items.length });
}

function bookTypeLabel(f) {
  if (f.kind === 'memory') return t('lib.memory');
  if (f.type === 'folder') return t('lib.kindProject', { n: f.fileCount || 0 });
  return t('lib.kindSingle');
}

function renderLibrary() {
  const grid = $('libraryGrid');
  let books = BROWSE.items.filter(f => (LIB_FILTER === 'all' || f.kind === LIB_FILTER));
  if (LIB_SEARCH) books = books.filter(f => (f.name + f.rel).toLowerCase().includes(LIB_SEARCH.toLowerCase()));
  if (!books.length) {
    grid.innerHTML = `<div class="library-empty"><span class="big">▤</span>${LIB_SEARCH ? t('lib.emptySearch') : (BROWSE.rel ? t('lib.emptyFolder') : t('lib.emptyRoot'))}</div>`;
    return;
  }
  let html = '';
  books.forEach((f, i) => {
    const display = f.name.replace(/\.[^.]+$/, '');
    const isMd = f.type === 'file' && /\.md$/i.test(f.name);
    const openHint = f.type === 'folder' ? t('lib.hintFolder') : (isMd ? t('lib.hintMd') : t('lib.hintFile'));
    html += `<div class="book" data-rel="${esc(f.rel)}" title="${esc(openHint)}：${esc(f.rel)}">
      <div class="book-cover">
        ${f.hasCover ? `<img src="cover://${encodeURIComponent(f.rel)}" alt="${esc(display)}">` :
          `<div class="book-placeholder"><span class="ph-icon">${f.type === 'folder' ? '▤' : '▧'}</span><span>${esc(display.slice(0, 18))}</span></div>`}
        <div class="book-spine"></div>
        <span class="book-badge ${f.kind==='memory'?'mem':''}">${bookTypeLabel(f)}</span>
        <div class="book-cover-actions">
          <button class="book-act" data-open-file="${esc(f.rel)}">${t('lib.openFile')}</button>
        </div>
      </div>
      <div class="book-meta"><div class="book-name" title="${esc(f.rel)}">${esc(display)}</div>
        ${DOC_SUMMARIES[f.rel] && DOC_SUMMARIES[f.rel].summary ? `<div class="book-summary" title="${esc(DOC_SUMMARIES[f.rel].summary)}">${esc(DOC_SUMMARIES[f.rel].summary)}</div>` : ''}
        ${DOC_SUMMARIES[f.rel] && DOC_SUMMARIES[f.rel].tags && DOC_SUMMARIES[f.rel].tags.length ? `<div class="book-tags">${DOC_SUMMARIES[f.rel].tags.slice(0,3).map(t => `<span class="book-tag">#${esc(t)}</span>`).join('')}</div>` : ''}
        <div class="book-date">${f.type==='folder'?(f.fileCount+(getLang()==='zh'?' 件 · ':' files · ')):''}${fmtSize(f.size)} · ${f.mtime ? f.mtime.slice(0,10) : ''}</div></div>
    </div>`;
    if ((i + 1) % 5 === 0 && i < books.length - 1) html += '<div class="shelf" style="grid-column:1/-1"></div>';
  });
  grid.innerHTML = html;
  attachCovers();
}

// 点击书封：文件夹→下钻进入；Markdown→内置编辑器；其他→系统默认程序
// fromTimeline=true 时 rel 来自全库时间线，可能不在当前浏览目录，需按路径本身判断
async function openBook(rel, fromTimeline) {
  const item = fromTimeline ? null : (BROWSE.items.find(x => x.rel === rel) || null);
  let isDir = item ? item.isDir : false;
  if (!item && !fromTimeline) {
    const book = LIB && LIB.books.find(x => x.rel === rel);
    isDir = !!book && book.type === 'folder';
  }
  if (isDir) { await loadLibrary(rel); return; }
  const isMd = (item ? item.name : rel).toLowerCase().endsWith('.md');
  if (isMd) {
    switchView('editor');
    await loadEditorFiles();
    await openEditorDoc(rel);
    return;
  }
  const r = unwrap(await api.openItem(rel));
  if (r && r.error) toast(t('openFail') + r.error);
}

async function generateCover(rel, item) {
  toast(t('lib.genning'));
  const cfg = COVER_CONFIG || { mode: 'procedural' };
  const r = unwrap(await api.coverGenerate(rel, {
    mode: cfg.mode || 'procedural',
    title: (item && item.title) || rel.split(/[\\/]/).pop(),
    kind: (item && item.kind) || 'artifact',
    date: item && item.mtime ? item.mtime.slice(0, 10) : '',
    python: cfg.python || 'python',
    dreamlite: cfg.dreamlite || {}
  }));
  if (!r) return;
  toast(cfg.mode === 'dreamlite' ? t('lib.genDoneAI') : t('lib.genDone'));
  await loadLibrary();
}

async function generateAllCovers() {
  const cfg = COVER_CONFIG || { mode: 'procedural' };
  toast(t('lib.genAllScan'));
  const r = unwrap(await api.coverAll({
    mode: cfg.mode || 'procedural', python: cfg.python || 'python', dreamlite: cfg.dreamlite || {},
    onlyMissing: true   // 已有封面的跳过，只补缺的；要全部重做可用单本「换封面」
  }));
  if (!r) return;
  toast(r.done.length
    ? t('lib.genAllDone', { n: r.done.length }) + (r.errors.length ? t('lib.genAllFail', { n: r.errors.length }) : '')
    : t('lib.genAllFresh', { n: r.total }));
  await loadLibrary(BROWSE.rel);
}

// Electron 自定义协议 cover:// 由 preload 转成真实路径较繁琐；这里用 data URI 兜底
async function attachCovers() {
  // 封面通过 IPC 读取后转 data URL，避免 file:// 在非沙箱下的 CORS 限制
  const imgs = document.querySelectorAll('img[src^="cover://"]');
  for (const img of imgs) {
    const rel = decodeURIComponent(img.getAttribute('src').slice('cover://'.length));
    try {
      const r = unwrap(await api.coverPath(rel));
      if (r) img.src = 'file:///' + r.replace(/\\/g, '/');
    } catch {}
  }
}

function fillSettings() {
  if (!STATE) return;
  $('archiveRootInput').value = STATE.isDefaultRoot ? '' : STATE.archiveRoot;
  $('archiveRootInput').placeholder = (getLang()==='zh'?'默认：':'Default: ') + STATE.appDir + (getLang()==='zh'?'\\资料库':'/Library');
  $('rootInfo').textContent = t('set.rootInfo', { a: STATE.appDir, c: STATE.configPath, w: STATE.appDirWritable ? 'Yes' : 'No' });
  $('aboutList').innerHTML = PLATFORMS.map(p => `<div class="about-item"><span class="dot" style="background:${p.color}"></span><div class="grow"><b>${esc(p.name)}</b> — ${esc(getLang()==='en' && p.noteEn ? p.noteEn : p.note)}</div><a href="#" data-doc="${p.doc}">${t('about.officialDoc')}</a></div>`).join('');
  return Promise.resolve();
}

async function loadCoverConfig() {
  const r = unwrap(await api.coverConfig()); if (!r) return;
  COVER_CONFIG = r;
  $('coverMode').value = r.mode || 'procedural';
  $('coverPython').value = r.python || 'python';
  const dl = r.dreamlite || {};
  $('dlRepo').value = dl.repo || ''; $('dlInfer').value = dl.infer || 'infer_mobile.py';
  $('dlModel').value = dl.modelId || 'models/DreamLite-mobile';
  $('dlDevice').value = dl.device || 'cuda'; $('dlSteps').value = dl.steps || 4;
  toggleDreamliteFields();
}

function toggleDreamliteFields() {
  $('dreamliteFields').classList.toggle('hidden', $('coverMode').value !== 'dreamlite');
}

async function checkCoverEnv() {
  const r = unwrap(await api.coverEnv()); if (!r) return;
  COVER_ENV = r;
  const mark = (b) => b ? '<span class="env-ok">✓ ' + (getLang()==='zh'?'就绪':'OK') + '</span>' : '<span class="env-no">✗ ' + (getLang()==='zh'?'未就绪':'missing') + '</span>';
  $('coverEnvResult').classList.remove('hidden');
  const zh = getLang() === 'zh';
  $('coverEnvResult').innerHTML = `${t('cover.python')}${mark(r.python)} ${r.detail.pythonVersion || ''}<br>
    ${t('cover.pillow')}${mark(r.pillow)} ${r.detail.pillowVersion || ''}<br>
    ${zh ? 'DreamLite 仓库：' : 'DreamLite repo: '}${mark(r.dreamlite)} ${r.detail.modelPath || ''}<br>
    ${zh ? '推理脚本：' : 'Infer script: '}${mark(r.infer)}<br>
    ${zh ? '模型权重：' : 'Model weights: '}${mark(r.weights)}`;
}

async function saveCoverConfig() {
  const dl = {
    repo: $('dlRepo').value.trim(), python: $('coverPython').value.trim() || 'python',
    modelId: $('dlModel').value.trim() || 'models/DreamLite-mobile',
    infer: $('dlInfer').value.trim() || 'infer_mobile.py',
    device: $('dlDevice').value.trim() || 'cuda',
    steps: parseInt($('dlSteps').value, 10) || 4
  };
  const r = unwrap(await api.coverConfigSave({ mode: $('coverMode').value, python: $('coverPython').value.trim() || 'python', dreamlite: dl }));
  if (r) { COVER_CONFIG = r; toast(t('set.coverSaved')); }
}

// ---------- 导入长期记忆 ----------
async function openMemoryModal() {
  $('memModal').classList.remove('hidden');
  $('memResult').textContent = '';
  await scanMemorySources();
}

async function scanMemorySources() {
  $('memMeta').textContent = t('mem.scanning');
  const d = unwrap(await api.memorySources());
  if (!d) { $('memMeta').textContent = t('mem.failed'); return; }
  MEM_SOURCES = d || [];
  const platforms = [...new Set(MEM_SOURCES.map(s => s.platform))];
  $('memMeta').textContent = t('mem.meta', { n: MEM_SOURCES.length, p: platforms.length, names: platforms.join('、') });
  renderMemorySources();
}

function renderMemorySources() {
  const box = $('memSourceList');
  if (!MEM_SOURCES.length) {
    box.innerHTML = '<div class="empty">' + t('mem.empty') + '</div>';
    $('btnMemImport').disabled = true;
    return;
  }
  // 按平台分组
  const groups = {};
  for (const s of MEM_SOURCES) (groups[s.platform] = groups[s.platform] || []).push(s);
  let html = '';
  for (const [platform, list] of Object.entries(groups)) {
    html += `<div class="mem-group"><div class="mem-group-head"><span class="dot" style="background:${PLATFORM_COLOR[Object.keys(PLATFORM_CN).find(k=>PLATFORM_CN[k]===platform)]||'#888'}"></span>${esc(platform)}<span class="cnt">${t('mem.files', { n: list.length })}</span></div>`;
    for (const s of list) {
      html += `<label class="mem-source" data-id="${esc(s.id)}">
        <input type="checkbox" class="mem-check" data-id="${esc(s.id)}">
        <div class="body">
          <div class="name">${esc(s.name)}</div>
          <div class="path">${esc(s.file)}</div>
          <div class="preview">${esc(s.preview || '')}</div>
        </div>
        <span class="lines">${t('mem.lines', { n: s.lines })} · ${fmtSize(s.size)}</span>
      </label>`;
    }
    html += '</div>';
  }
  box.innerHTML = html;
  updateMemImportButton();
}

function updateMemImportButton() {
  const any = !!document.querySelector('.mem-check:checked');
  $('btnMemImport').disabled = !any;
}

function hideMemoryModal() { $('memModal').classList.add('hidden'); }

async function doMemoryImport() {
  const ids = [...document.querySelectorAll('.mem-check:checked')].map(c => c.dataset.id);
  if (!ids.length) { toast(t('mem.selectFirst')); return; }
  const btn = $('btnMemImport'); btn.disabled = true; btn.textContent = t('mem.importing');
  $('memResult').textContent = '';
  const r = unwrap(await api.memoryImport(ids));
  btn.disabled = false; btn.textContent = t('mem.import');
  if (!r) return;
  $('memResult').textContent = t('mem.result', { a: r.added, s: r.skipped, n: r.sources });
  toast(t('mem.result', { a: r.added, s: r.skipped, n: r.sources }));
  await loadLibrary();
}

// ---------- Markdown 编辑器 ----------
function editorDirty(dirty) {
  EDITOR.dirty = dirty;
  const el = $('editorSaveState');
  if (dirty) { el.textContent = t('ed.unsaved'); el.className = 'editor-save-state dirty'; }
  else { el.textContent = EDITOR.rel ? t('ed.saved') : t('ed.unmodified'); el.className = 'editor-save-state' + (EDITOR.rel ? ' saved' : ''); }
}

// 收集资料库中所有 .md 文档（含项目文件夹内的），用于下拉选择
async function loadEditorFiles() {
  const d = unwrap(await api.scan()); if (!d) return;
  LIB = d;
  const mds = [];
  for (const b of d.books) {
    if (b.type === 'file' && /\.md$/i.test(b.title)) mds.push({ rel: b.rel, name: b.rel.replace(/\\/g, '/') });
    else if (b.type === 'folder') {
      for (const f of (b.files || [])) if (/\.md$/i.test(f.name)) mds.push({ rel: f.rel, name: f.rel.replace(/\\/g, '/') });
    }
  }
  const sel = $('editorFileSelect');
  const cur = EDITOR.rel;
  sel.innerHTML = '<option value="">' + t('ed.select') + '</option>' + mds.map(m =>
    `<option value="${esc(m.rel)}">${esc(m.name)}</option>`).join('');
  if (cur && mds.some(m => m.rel === cur)) sel.value = cur;
  else if (cur && !mds.some(m => m.rel === cur)) {
    // 当前文档不在列表（如刚新建未刷新），保留一个临时项
    sel.innerHTML += `<option value="${esc(cur)}">${esc(cur.replace(/\\/g,'/'))} · ${getLang()==='zh'?'当前':'current'}</option>`;
    sel.value = cur;
  }
}

async function openEditorDoc(rel, content, lineNo) {
  if (!rel) {
    EDITOR = { rel: '', original: '', dirty: false, mode: EDITOR.mode };
    $('editorInput').value = '';
    $('editorPath').textContent = t('ed.noDoc');
    $('editorPreview').innerHTML = '<div class="editor-empty-preview">' + t('ed.emptyPreview') + '</div>';
    editorDirty(false);
    updateEditorStats();
    return;
  }
  let text = content;
  if (text == null) {
    const r = unwrap(await api.readFile(rel));
    if (!r) return;
    if (r.tooLarge) { toast(t('ed.tooLarge')); return; }
    text = r.content;
  }
  EDITOR.rel = rel; EDITOR.original = text;
  $('editorInput').value = text;
  $('editorPath').textContent = rel.replace(/\\/g, '/');
  editorDirty(false);
  renderPreview();
  updateEditorStats();
  const sel = $('editorFileSelect');
  if (![...sel.options].some(o => o.value === rel)) sel.innerHTML += `<option value="${esc(rel)}">${esc(rel.replace(/\\/g,'/'))}</option>`;
  sel.value = rel;
  if (lineNo && lineNo > 0) {
    const ta = $('editorInput');
    const lines = text.split('\n');
    let pos = 0;
    for (let i = 0; i < Math.min(lineNo - 1, lines.length); i++) pos += lines[i].length + 1;
    setTimeout(() => {
      ta.focus();
      ta.setSelectionRange(pos, pos + (lines[lineNo - 1] || '').length);
      const lineH = parseFloat(getComputedStyle(ta).lineHeight) || 22;
      ta.scrollTop = Math.max(0, (lineNo - 4) * lineH);
      toast(t('search.located', { n: lineNo }));
    }, 60);
  }
}

function renderPreview() {
  const raw = $('editorInput').value;
  const box = $('editorPreview');
  if (!raw.trim()) { box.innerHTML = '<div class="editor-empty-preview">' + t('ed.emptyPreview') + '</div>'; return; }
  try {
    box.innerHTML = window.marked ? window.marked.parse(raw, { gfm: true, breaks: true }) : '<pre>' + esc(raw) + '</pre>';
  } catch (e) { box.textContent = raw; }
}

function updateEditorStats() {
  const content = $('editorInput').value;
  const chars = content.replace(/\s/g, '').length;
  const lines = content ? content.split(/\n/).length : 0;
  $('editorStats').textContent = t('ed.stats', { c: chars, l: lines });
}

function onEditorInput() {
  editorDirty($('editorInput').value !== EDITOR.original);
  renderPreview();
  updateEditorStats();
}

async function saveEditorDoc() {
  if (!EDITOR.rel) { toast(t('ed.needDoc')); return; }
  const content = $('editorInput').value;
  const r = unwrap(await api.saveFile(EDITOR.rel, content));
  if (r === null) return;
  EDITOR.original = content;
  editorDirty(false);
  toast(t('ed.savedToast', { p: EDITOR.rel.replace(/\\/g, '/') }));
  // 内容变了，摘要/标签缓存作废，下次进书架自动重算
  delete DOC_SUMMARIES[EDITOR.rel];
}

// 工具栏：在光标处插入 Markdown 语法
function applyMarkdown(kind) {
  const ta = $('editorInput');
  if (!EDITOR.rel || ta.disabled) { toast(t('ed.needDoc')); return; }
  const start = ta.selectionStart, end = ta.selectionEnd;
  const sel = ta.value.slice(start, end);
  let insert = '', selStart = 0, selEnd = 0;
  const wrap = (before, after, ph) => {
    const body = sel || ph;
    insert = before + body + after;
    selStart = before.length; selEnd = before.length + body.length;
  };
  const linePrefix = (prefix, ph) => {
    const lineStart = ta.value.lastIndexOf('\n', start - 1) + 1;
    const block = sel || ph;
    const lines = block.split('\n').map(l => prefix + l).join('\n');
    insert = lines; selStart = 0; selEnd = lines.length;
    ta.setSelectionRange(lineStart, end);
    return lineStart;
  };
  let rangeStart = start, rangeEnd = end;
  switch (kind) {
    case 'h1': case 'h2': case 'h3': {
      const n = kind[1];
      const p = '#'.repeat(Number(n)) + ' ';
      const ls = ta.value.lastIndexOf('\n', start - 1) + 1;
      const block = sel || (getLang()==='zh'?'标题':'Heading');
      insert = block.split('\n').map(l => p + l).join('\n');
      selStart = p.length; selEnd = insert.length;
      rangeStart = ls; rangeEnd = end;
      break;
    }
    case 'bold': wrap('**', '**', getLang()==='zh'?'加粗文字':'bold text'); break;
    case 'italic': wrap('*', '*', getLang()==='zh'?'斜体文字':'italic text'); break;
    case 'strike': wrap('~~', '~~', getLang()==='zh'?'删除线':'strikethrough'); break;
    case 'ul': rangeStart = linePrefix('- ', getLang()==='zh'?'列表项':'list item'); rangeEnd = ta.selectionEnd; break;
    case 'ol': {
      const ls = ta.value.lastIndexOf('\n', start - 1) + 1;
      const block = sel || (getLang()==='zh'?'列表项':'list item');
      insert = block.split('\n').map((l, i) => (i + 1) + '. ' + l).join('\n');
      selStart = 0; selEnd = insert.length; rangeStart = ls; rangeEnd = end;
      break;
    }
    case 'quote': rangeStart = linePrefix('> ', getLang()==='zh'?'引用内容':'quote'); rangeEnd = ta.selectionEnd; break;
    case 'link': wrap('[', '](https://)', getLang()==='zh'?'链接文字':'link text'); break;
    case 'code': wrap('`', '`', getLang()==='zh'?'代码':'code'); break;
    case 'codeblock': wrap('```\n', '\n```', getLang()==='zh'?'代码内容':'code'); break;
    case 'table':
      insert = '\n| A | B | C |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n';
      selStart = insert.indexOf('A'); selEnd = selStart + 1;
      break;
    case 'hr': insert = '\n---\n'; selStart = insert.length; selEnd = insert.length; break;
  }
  ta.setRangeText(insert, rangeStart, rangeEnd, 'end');
  ta.focus();
  ta.setSelectionRange(rangeStart + selStart, rangeStart + selEnd);
  onEditorInput();
}

function setEditorMode(mode) {
  EDITOR.mode = mode;
  const shell = document.getElementById('editorBody').parentElement;
  shell.classList.remove('mode-edit', 'mode-preview');
  if (mode !== 'split') shell.classList.add('mode-' + mode);
  document.querySelectorAll('#editorViewMode .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
}

async function newEditorDoc() {
  const name = prompt(t('ed.newName'), t('ed.newDefault'));
  if (!name || !name.trim()) return;
  const r = unwrap(await api.createDoc('', name.trim()));
  if (!r) return;
  toast(t('ed.created', { p: r.replace(/\\/g, '/') }));
  await loadEditorFiles();
  await openEditorDoc(r, '# ' + name.trim().replace(/\.md$/i, '') + '\n\n');
}

// ---------- 全文搜索 ----------
async function runGlobalSearch() {
  const q = $('globalSearchInput').value.trim();
  if (!q) { $('searchMeta').textContent = t('search.needInput'); $('searchResults').innerHTML = ''; return; }
  const opts = { regex: $('searchRegex').checked, caseSensitive: $('searchCase').checked };
  $('searchMeta').textContent = t('search.searching');
  const r = unwrap(await api.search(q, opts));
  if (!r) { $('searchMeta').textContent = t('search.failed'); return; }
  SEARCH_RESULTS = r.hits || [];
  $('searchMeta').textContent = r.count
    ? t('search.result', { n: r.count, f: r.files }) + (r.count >= 500 ? t('search.limit') : '')
    : t('search.none', { q: q, f: r.files });
  renderSearchResults();
}

function renderSearchResults() {
  const box = $('searchResults');
  if (!SEARCH_RESULTS.length) {
    box.innerHTML = '<div class="search-empty">' + t('search.empty') + '</div>';
    return;
  }
  box.innerHTML = SEARCH_RESULTS.map((h, i) => {
    const body = (h.segs && h.segs.length)
      ? h.segs.map(s => s.hit ? `<mark>${esc(s.text)}</mark>` : esc(s.text)).join('')
      : esc(h.text);
    const isMd = /\.md$/i.test(h.name);
    return `<div class="search-hit" data-idx="${i}" title="${isMd ? t('search.openMd') : t('search.openFile')}：${esc(h.rel)}">
      <div class="search-hit-head"><span class="search-hit-file">${esc(h.rel)}</span><span class="search-hit-line">${t('search.line', { n: h.line })}</span></div>
      <div class="search-hit-text">${body}</div>
    </div>`;
  }).join('');
}

async function openSearchHit(idx) {
  const h = SEARCH_RESULTS[idx];
  if (!h) return;
  if (/\.md$/i.test(h.name)) {
    switchView('editor');
    await loadEditorFiles();
    await openEditorDoc(h.rel, undefined, h.line);
  } else {
    const r = unwrap(await api.openItem(h.rel));
    if (r && r.error) toast(t('openFail') + r.error);
  }
}

// ---------- 时间线 ----------
let TIMELINE_MODE = 'map';
let MAP_DATA = null;
const MAP_VIEW = { scale: 1, x: 60, y: 40, collapsed: new Set() };
const AGENT_COLORS = {
  'claude-code':'#D97757', 'cursor':'#1D9E75', 'workbuddy':'#5B6BF5', 'codex':'#10A37F',
  'copilot':'#6E40C9', 'gemini':'#4285F4', 'qoder':'#F59E0B', 'opencode':'#14B8A6',
  'agentvault':'#8B5CF6', 'unknown':'#9CA3AF'
};
function agentColor(id) { return AGENT_COLORS[id] || '#0EA5E9'; }

// 重命名文件（列表/导图/右键共用）
let RENAME_TARGET = '';
function openRenameDialog(rel) {
  RENAME_TARGET = rel;
  const oldName = rel.split(/[\\/]/).pop();
  const input = $('renameInput');
  input.value = oldName;
  $('renameModal').classList.remove('hidden');
  setTimeout(() => { input.focus(); input.select(); }, 30);
}
function closeRenameDialog() { $('renameModal').classList.add('hidden'); RENAME_TARGET = ''; }

async function confirmRename() {
  const rel = RENAME_TARGET;
  if (!rel) return;
  const oldName = rel.split(/[\\/]/).pop();
  const name = String($('renameInput').value || '').trim();
  if (!name || name === oldName) { closeRenameDialog(); return; }
  closeRenameDialog();
  const r = unwrap(await api.renameFile(rel, name));
  if (!r) return;
  toast(t('tl.renamed') + '：' + name);
  // 刷新当前视图（列表或导图），并同步资料库状态
  refreshTimelineCurrent();
  if (STATE) { const s = unwrap(await api.scan()); if (s) { LIB = s; STATE.archive = s; } }
}

// 右键上下文菜单
let CTX_REL = '';
function showCtxMenu(x, y, rel) {
  CTX_REL = rel;
  const menu = $('ctxMenu');
  menu.classList.remove('hidden');
  // 先显示以获得尺寸，再定位避免溢出屏幕
  menu.style.left = '0px'; menu.style.top = '0px';
  const w = menu.offsetWidth || 180, h = menu.offsetHeight || 120;
  menu.style.left = Math.min(x, window.innerWidth - w - 8) + 'px';
  menu.style.top = Math.min(y, window.innerHeight - h - 8) + 'px';
}
function hideCtxMenu() { $('ctxMenu').classList.add('hidden'); CTX_REL = ''; }

// 渲染层按路径推断 agent（与主进程 timeline.js 的关键词保持一致）
function detectAgentFromPath(rel) {
  const s = String(rel || '');
  const rules = [
    ['claude-code','Claude Code',/claude[\s_-]?code|claude/i],
    ['cursor','Cursor',/cursor/i],
    ['workbuddy','WorkBuddy',/workbuddy/i],
    ['codex','Codex',/codex|openai[\s_-]?code/i],
    ['copilot','GitHub Copilot',/copilot/i],
    ['gemini','Gemini',/gemini|bard/i],
    ['qoder','Qoder',/qoder|qcode/i],
    ['opencode','OpenCode',/opencode/i],
    ['agentvault','AgentVault',/agentvault/i]
  ];
  for (const [id, name, re] of rules) if (re.test(s)) return { id, name };
  return null;
}

async function loadTimeline() {
  const limit = parseInt($('timelineLimit').value, 10) || 60;
  const d = unwrap(await api.timeline({ limit }));
  if (!d) return;
  $('timelineSub').textContent = t('tl.stat', { f: d.totalFiles, d: d.totalDays, p: d.projects, s: fmtSize(d.totalSize) });
  const body = $('timelineBody');
  if (!d.days.length) { body.innerHTML = '<div class="search-empty">' + t('tl.empty') + '</div>'; return; }
  body.innerHTML = d.days.map((day, di) => `<div class="tl-day${di === 0 ? ' tl-today' : ''}">
    <div class="tl-date"><span class="tl-date-dot"></span><b>${esc(day.date)}</b><small>${t('tl.count', { n: day.count })}</small></div>
    <div class="tl-items">${day.items.map(it => {
      const ag = detectAgentFromPath(it.rel);
      const color = ag ? agentColor(ag.id) : '#9CA3AF';
      const agName = ag ? ag.name : t('tl.unknownAgent');
      return `<div class="tl-item" data-rel="${esc(it.rel)}">
        <span class="tl-kind ${it.kind==='memory'?'mem':''}" title="${esc(it.rel)}">${it.isMd?'📝':'📄'}</span>
        <span class="tl-item-main">
          <span class="tl-name" title="${esc(it.rel)}">${esc(it.name)}</span>
          <span class="tl-item-sub"><span class="tl-agent-tag" style="--ag:${color}">${esc(agName)}</span><span class="tl-proj">${esc(it.project)}</span><span class="tl-path">${esc(it.rel)}</span></span>
        </span>
        <span class="tl-time">${it.mtime ? it.mtime.slice(11,16) : ''}</span>
        <span class="tl-actions">
          <button class="tl-btn" data-act="open" title="${esc(t('tl.open'))}">↗</button>
          <button class="tl-btn" data-act="rename" title="${esc(t('tl.rename'))}">✎</button>
          <button class="tl-btn" data-act="locate" title="${esc(t('tl.locate'))}">📂</button>
        </span>
      </div>`;
    }).join('')}</div>
  </div>`).join('');
}

function setTimelineMode(mode) {
  TIMELINE_MODE = mode;
  document.querySelectorAll('#timelineMode .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
  const isMap = mode === 'map';
  $('timelineBody').classList.toggle('hidden', isMap);
  $('mindmapWrap').classList.toggle('hidden', !isMap);
  // 两种模式都要主动加载，否则切过去是空白（必须点刷新才出）
  refreshTimelineCurrent();
}

async function loadMindMap() {
  const limit = parseInt($('timelineLimit').value, 10) || 60;
  const d = unwrap(await api.timelineMap({ limit }));
  if (!d) return;
  MAP_DATA = d;
  const stat = $('timelineSub');
  if (stat) {
    const agentCount = new Set((d.days || []).flatMap(x => x.children || []).map(a => a.agentId)).size;
    stat.textContent = t('tl.mapStat', { f: d.totalFiles, d: d.totalDays, a: agentCount });
  }
  if (!d.days || !d.days.length) {
    $('mindmapSvg').innerHTML = '';
    return;
  }
  renderMindMap();
  // 首次绘制后自动适应画幅：等布局稳定，确保画布有真实尺寸
  requestAnimationFrame(() => requestAnimationFrame(() => fitMindMap()));
}

// 计算可见节点布局：根 → 日期 → agent → 项目 → 文件，水平树，纵向排布
function layoutMindMap() {
  const ROW_H = 46, COL_W = 250;
  const nodes = [], links = [];
  let yCursor = 0;
  const root = { id: 'root', name: t('tl.title'), kind: 'root', children: MAP_DATA.days, _depth: 0 };
  let maxDepth = 0;

  function visibleChildren(node) {
    if (node.kind === 'file' || !node.children) return [];
    if (MAP_VIEW.collapsed.has(node.id)) return [];
    return node.children;
  }

  function place(node, depth, parent) {
    maxDepth = Math.max(maxDepth, depth);
    const kids = visibleChildren(node);
    let cy;
    if (!kids.length) { cy = yCursor; yCursor += ROW_H; }
    else {
      const childY = kids.map(k => place(k, depth + 1, node));
      cy = (childY[0] + childY[childY.length - 1]) / 2;
    }
    const label = node.kind === 'file' ? node.name : (node.name || node.date);
    nodes.push({
      id: node.id, name: label, kind: node.kind, depth, x: depth * COL_W, y: cy,
      agentId: node.agentId, rel: node.rel, isMd: node.isMd, dataKind: node.kindNode || node.kind,
      hasChildren: !!(node.children && node.children.length), collapsed: MAP_VIEW.collapsed.has(node.id),
      date: node.date, mtime: node.mtime, size: node.size
    });
    if (parent) links.push({ from: parent.id, to: node.id });
    return cy;
  }
  place(root, 0, null);
  return { nodes, links, maxDepth, width: (maxDepth + 1) * COL_W, height: yCursor };
}

function renderMindMap() {
  const svg = $('mindmapSvg');
  if (!MAP_DATA || !MAP_DATA.days.length) { svg.innerHTML = ''; return; }
  const layout = layoutMindMap();
  MAP_LAYOUT = layout;
  const NS = 'http://www.w3.org/2000/svg';
  const mk = (tag, attrs) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
  svg.innerHTML = '';

  const g = mk('g', { id: 'mapScene', transform: `translate(${MAP_VIEW.x},${MAP_VIEW.y}) scale(${MAP_VIEW.scale})` });

  // 连线
  const byId = {};
  layout.nodes.forEach(n => byId[n.id] = n);
  for (const l of layout.links) {
    const a = byId[l.from], b = byId[l.to];
    if (!a || !b) continue;
    const aW = a.kind === 'root' ? 186 : (a.kind === 'file' ? 220 : 200);
    const x1 = a.x + aW, y1 = a.y, x2 = b.x, y2 = b.y;
    const mx = (x1 + x2) / 2;
    const color = (b.kind === 'agent') ? agentColor(b.agentId) : '#c9ced6';
    g.appendChild(mk('path', {
      d: `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`,
      fill: 'none', stroke: color, 'stroke-width': (b.kind === 'agent' ? 2.2 : 1.4), 'stroke-opacity': .75
    }));
  }

  // 节点
  for (const n of layout.nodes) {
    const w = n.kind === 'root' ? 186 : (n.kind === 'file' ? 220 : 200);
    const h = n.kind === 'file' ? 32 : 38;
    const grp = mk('g', { class: 'map-node' + (n.kind === 'file' ? ' map-file' : ''), 'data-id': n.id, transform: `translate(${n.x},${n.y - h/2})`, style: 'cursor:pointer' });
    let fill = '#fff', stroke = '#d5d9e0', color = '#1f2329', fs = 14;
    if (n.kind === 'root') { fill = '#3b6fd4'; stroke = '#3b6fd4'; color = '#fff'; fs = 15; }
    else if (n.kind === 'date') { fill = '#eef2f8'; stroke = '#c9d6ea'; color = '#2b4a7a'; fs = 14; }
    else if (n.kind === 'agent') { fill = agentColor(n.agentId); stroke = agentColor(n.agentId); color = '#fff'; fs = 14; }
    else if (n.kind === 'project') { fill = '#f5f7fa'; stroke = '#dde2ea'; color = '#374151'; fs = 13; }
    else if (n.kind === 'file') { fill = '#fffdf7'; stroke = '#e6dcc5'; color = '#6b5b3e'; fs = 12.5; }
    grp.appendChild(mk('rect', { x: 0, y: 0, width: w, height: h, rx: 7, fill, stroke, 'stroke-width': 1 }));
    const txt = mk('text', { x: 10, y: h/2 + 4, fill: color, 'font-size': fs, 'font-family': 'inherit' });
    let label = n.name || '';
    const maxChars = Math.floor((w - 24) / (fs * 0.62));
    if (label.length > maxChars) label = label.slice(0, maxChars - 1) + '…';
    txt.textContent = label;
    grp.appendChild(txt);
    if (n.hasChildren) {
      const badge = mk('text', { x: w - 12, y: h/2 + 4, fill: n.kind === 'agent' || n.kind === 'root' ? 'rgba(255,255,255,.85)' : '#9ca3af', 'font-size': 11, 'text-anchor': 'end' });
      badge.textContent = n.collapsed ? '+' : '−';
      grp.appendChild(badge);
    }
    grp.addEventListener('click', (e) => {
      e.stopPropagation();
      if (n.kind === 'file') {
        if (n.rel) openBook(n.rel, true);
      } else if (n.hasChildren) {
        if (MAP_VIEW.collapsed.has(n.id)) MAP_VIEW.collapsed.delete(n.id);
        else MAP_VIEW.collapsed.add(n.id);
        renderMindMap();
      }
    });
    if (n.kind === 'file' && n.rel) {
      const title = mk('title', {});
      title.textContent = (n.name || '') + ' · ' + (getLang()==='zh'?'单击打开/编辑，右键定位文件':'Click to open/edit, right-click to locate');
      grp.appendChild(title);
      grp.addEventListener('contextmenu', (e) => {
        e.preventDefault(); e.stopPropagation();
        showCtxMenu(e.clientX, e.clientY, n.rel);
      });
    }
    g.appendChild(grp);
  }
  svg.appendChild(g);
  updateZoomLabel();
}

let MAP_LAYOUT = null;
function updateZoomLabel() {
  const el = $('mapZoomLabel');
  if (el) el.textContent = Math.round(MAP_VIEW.scale * 100) + '%';
}
function applyMapTransform() {
  const g = $('mapScene');
  if (g) g.setAttribute('transform', `translate(${MAP_VIEW.x},${MAP_VIEW.y}) scale(${MAP_VIEW.scale})`);
  updateZoomLabel();
}
function zoomMap(factor, cx, cy) {
  const old = MAP_VIEW.scale;
  const next = Math.min(3, Math.max(0.15, old * factor));
  if (cx != null) {
    MAP_VIEW.x = cx - (cx - MAP_VIEW.x) * (next / old);
    MAP_VIEW.y = cy - (cy - MAP_VIEW.y) * (next / old);
  }
  MAP_VIEW.scale = next;
  applyMapTransform();
}
function fitMindMap() {
  if (!MAP_LAYOUT) return;
  const box = $('mindmapCanvas').getBoundingClientRect();
  if (!box.width || !box.height) return; // 画布尚未布局完成，跳过
  const pad = 36;
  const sx = (box.width - pad * 2) / Math.max(1, MAP_LAYOUT.width);
  const sy = (box.height - pad * 2) / Math.max(1, MAP_LAYOUT.height);
  // 下限 0.8：内容少时保持可读的大字号，不压缩成蚂蚁；上限 1.25
  MAP_VIEW.scale = Math.min(1.25, Math.max(0.8, Math.min(sx, sy)));
  // 内容小于画幅时居中显示，更美观
  const scaledW = MAP_LAYOUT.width * MAP_VIEW.scale;
  const scaledH = MAP_LAYOUT.height * MAP_VIEW.scale;
  MAP_VIEW.x = scaledW < box.width ? (box.width - scaledW) / 2 : pad;
  MAP_VIEW.y = scaledH < box.height ? (box.height - scaledH) / 2 : pad;
  applyMapTransform();
}

function initMindMapInteractions() {
  const canvas = $('mindmapCanvas');
  const svg = $('mindmapSvg');
  let dragging = false, sx = 0, sy = 0, ox = 0, oy = 0;
  svg.addEventListener('wheel', (e) => {
    e.preventDefault();
    const rect = canvas.getBoundingClientRect();
    zoomMap(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX - rect.left, e.clientY - rect.top);
  }, { passive: false });
  svg.addEventListener('mousedown', (e) => {
    if (e.target.closest('.map-node')) return;
    dragging = true; sx = e.clientX; sy = e.clientY; ox = MAP_VIEW.x; oy = MAP_VIEW.y;
    svg.classList.add('dragging');
  });
  window.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    MAP_VIEW.x = ox + (e.clientX - sx); MAP_VIEW.y = oy + (e.clientY - sy);
    applyMapTransform();
  });
  window.addEventListener('mouseup', () => { dragging = false; svg.classList.remove('dragging'); });
}

// ---------- Git 同步 ----------
async function loadGitStatus() {
  const box = $('gitInfo');
  const d = unwrap(await api.gitStatus());
  if (!d) { box.textContent = t('mem.failed'); return; }
  if (d.git === false) { box.innerHTML = '<span class="git-warn">' + t('set.gitNoGit', { e: esc(d.gitError || '') }) + '</span>'; return; }
  if (!d.repo) { box.innerHTML = '<span class="git-warn">' + t('set.gitNoRepo') + '</span>'; return; }
  const remote = (d.remotes || []).length ? esc(d.remotes[0]) : '<span class="git-warn">' + t('set.gitNoRemote') + '</span>';
  let html = t('set.gitRepo', { b: esc(d.branch), r: remote }) + '<br>' + t('set.gitChanges', { n: d.filesCount || 0 });
  if (d.files && d.files.length) html += `<div class="git-file-list">${d.files.map(f => '<div>' + esc(f) + '</div>').join('')}</div>`;
  box.innerHTML = html;
}

async function doGit(op, arg) {
  let r;
  switch (op) {
    case 'init': r = unwrap(await api.gitInit()); break;
    case 'commit': r = unwrap(await api.gitCommit(arg)); break;
    case 'remote': r = unwrap(await api.gitRemote(arg)); break;
    case 'pull': r = unwrap(await api.gitPull()); break;
    case 'push': r = unwrap(await api.gitPush()); break;
    case 'sync': r = unwrap(await api.gitSync(arg)); break;
  }
  if (!r) return;
  const okOp = r.ok !== false;
  const msg = okOp ? (r.nothing ? t('set.gitNoChange') : t('set.gitDone', { op: op })) : t('set.gitFail', { op: r.stage || op, e: r.err || r.out || '' });
  toast(msg);
  if (okOp && (r.out || r.pull || r.push)) {
    const detail = [r.out, r.pull && r.pull.out, r.push && r.push.out].filter(Boolean).join('\n').slice(0, 500);
    $('gitInfo').innerHTML = `<span class="git-ok">${esc(msg)}</span><div class="git-file-list"><div>${esc(detail)}</div></div>`;
  }
  await loadGitStatus();
}

// ---------- 记忆冲突检测 ----------
function renderConflicts(c, target) {
  const box = typeof target === 'string' ? $(target) : target;
  if (!box) return;
  if (!c || !c.count) { box.innerHTML = '<span style="color:var(--green)">' + t('set.conflictNone') + '</span>'; return; }
  box.innerHTML = '<b>' + t('set.conflictFound', { n: c.count }) + '</b>'  + c.pairs.map(p => `<div class="conflict-pair">
    <div class="reason">${esc(p.reason)}${p.shared && p.shared.length ? t('set.conflictReason', { s: esc(p.shared.join('、')) }) : ''}</div>
    <div class="side">${esc(p.a)} <small style="color:var(--muted2)">（${esc(p.sourceA)}）</small></div>
    <div class="vs">VS</div>
    <div class="side">${esc(p.b)} <small style="color:var(--muted2)">（${esc(p.sourceB)}）</small></div>
  </div>`).join('');
}

async function scanConflicts() {
  const r = unwrap(await api.memoryConflicts());
  if (!r) return;
  renderConflicts(r, 'conflictResult');
  const hint = $('memConflictHint');
  if (hint) hint.textContent = r.count ? t('mem.conflictFound', { n: r.count }) : t('mem.conflictNone');
  const box = $('memConflictBox');
  if (box) { renderConflicts(r, box); box.classList.remove('hidden'); }
}

// ---------- 命令面板 ----------
// 采用 key + getter，语言切换后 label/hint 自动跟随当前语言
const CMD_DEFS = [
  { k: 'cmd.overview', hk: 'cmd.nav', act: () => switchView('overview') },
  { k: 'cmd.inject', hk: 'cmd.nav', act: () => switchView('inject') },
  { k: 'cmd.archive', hk: 'cmd.nav', act: () => switchView('archive') },
  { k: 'cmd.search', hk: 'cmd.nav', act: () => switchView('search') },
  { k: 'cmd.timeline', hk: 'cmd.nav', act: () => switchView('timeline') },
  { k: 'cmd.editor', hk: 'cmd.nav', act: () => switchView('editor') },
  { k: 'cmd.settings', hk: 'cmd.nav', act: () => switchView('settings') },
  { k: 'cmd.genCover', hk: 'cmd.op', act: () => { switchView('archive'); generateAllCovers(); } },
  { k: 'cmd.importMem', hk: 'cmd.op', act: () => { switchView('archive'); openMemoryModal(); } },
  { k: 'cmd.newDoc', hk: 'cmd.op', act: () => { switchView('editor'); newEditorDoc(); } },
  { k: 'cmd.gitSync', hk: 'cmd.op', act: () => { switchView('settings'); doGit('sync', ''); } },
  { k: 'cmd.conflict', hk: 'cmd.op', act: () => { switchView('settings'); scanConflicts(); } }
].map(c => Object.defineProperties(c, {
  label: { get() { return t(this.k); } },
  hint: { get() { return t(this.hk); } }
}));

async function openCommandPalette() {
  $('cmdOverlay').classList.remove('hidden');
  $('cmdInput').value = '';
  CMD_ITEMS = CMD_DEFS.slice(); CMD_INDEX = 0;
  renderCommands();
  setTimeout(() => $('cmdInput').focus(), 30);
  // 首次打开时资料库可能尚未加载，补一次 scan 让「按文件名搜文档」可用
  if (!LIB || !LIB.books) {
    const d = unwrap(await api.scan());
    if (d) { LIB = d; renderCommands(); }
  }
}
function closeCommandPalette() { $('cmdOverlay').classList.add('hidden'); }

function renderCommands() {
  const q = $('cmdInput').value.trim().toLowerCase();
  let list = CMD_DEFS;
  if (q) {
    list = CMD_DEFS.filter(c => c.label.toLowerCase().includes(q) || c.hint.includes(q));
    // 文档名匹配：如果当前有 LIB，把匹配的文档也加进来
    if (LIB && LIB.books) {
      for (const b of LIB.books) {
        if (b.type === 'file' && /\.md$/i.test(b.title) && b.title.toLowerCase().includes(q)) {
          list = list.concat([{ label: b.rel.replace(/\\/g, '/'), hint: t('cmd.doc'), rel: b.rel,
            act: () => { switchView('editor'); loadEditorFiles().then(() => openEditorDoc(b.rel)); } }]);
        } else if (b.type === 'folder') {
          for (const f of (b.files || [])) {
            if (/\.md$/i.test(f.name) && f.name.toLowerCase().includes(q)) {
              list = list.concat([{ label: f.rel.replace(/\\/g, '/'), hint: t('cmd.doc'), rel: f.rel,
                act: () => { switchView('editor'); loadEditorFiles().then(() => openEditorDoc(f.rel)); } }]);
            }
          }
        }
      }
    }
  }
  CMD_ITEMS = list.slice(0, 40);
  if (CMD_INDEX >= CMD_ITEMS.length) CMD_INDEX = 0;
  $('cmdList').innerHTML = CMD_ITEMS.length
    ? CMD_ITEMS.map((c, i) => `<div class="cmd-item ${i===CMD_INDEX?'active':''}" data-idx="${i}">
        <span class="cmd-icon">${c.rel ? '▤' : '›'}</span>
        <span class="cmd-label">${esc(c.label)}</span><span class="cmd-hint">${esc(c.hint)}</span>
      </div>`).join('')
    : '<div class="search-empty">' + t('cmd.empty') + '</div>';
}

function runCommand(idx) {
  const c = CMD_ITEMS[idx == null ? CMD_INDEX : idx];
  closeCommandPalette();
  if (c && typeof c.act === 'function') c.act();
}

function showModal(title, body) {
  const box = document.querySelector('.modal-box');
  // 详情弹窗可能替换过结构；确保标准结构存在
  if (!$('modalTitle') || !$('modalBody')) {
    box.innerHTML = `<div class="modal-head"><h3 id="modalTitle">${t('common.preview')}</h3><button class="modal-close" id="modalClose">×</button></div>
      <pre id="modalBody"></pre>
      <div class="modal-foot"><button class="btn" id="modalCancel">${t('common.close')}</button></div>`;
    $('modalClose').onclick = hideModal; $('modalCancel').onclick = hideModal;
  }
  $('modalTitle').textContent = title; $('modalBody').textContent = body;
  $('modal').classList.remove('hidden');
}
function hideModal() { $('modal').classList.add('hidden'); }

// ---------- 事件绑定 ----------
initWindowButtons();
$('themeGrid').onclick = (e) => {
  const card = e.target.closest('.theme-card');
  if (card) chooseTheme(card.dataset.theme);
};
$('languageSelect').onchange = (e) => chooseLanguage(e.target.value);
document.querySelectorAll('.nav-item').forEach(b => b.onclick = () => switchView(b.dataset.view));
document.querySelectorAll('[data-goto]').forEach(a => a.onclick = (e) => { e.preventDefault(); switchView(a.dataset.goto); });
$('btnOpenRoot').onclick = () => api.openRoot();

$('btnDiscover').onclick = runDiscovery;
$('btnInjectSelected').onclick = injectSelected;
$('discoverList').onchange = updateBatchButton;

$('btnPickProject').onclick = async () => { const p = unwrap(await api.pickDir()); if (p) { PROJECT_PATH = p; $('projectPath').value = p; refreshAll().then(loadPlatforms); } };
$('projectPath').oninput = (e) => { PROJECT_PATH = e.target.value.trim(); };
$('projectPath').onchange = () => refreshAll().then(loadPlatforms);

$('platformList').onclick = async (e) => {
  const b = e.target.closest('button[data-act]'); if (!b) return;
  const id = b.dataset.id, act = b.dataset.act;
  if (act === 'preview') { const r = unwrap(await api.preview(id, STATE.archiveRoot)); if (r) showModal(t('previewTitle') + (PLATFORM_CN[id]||id), r); return; }
  const scopeEl = document.querySelector(`input[name="scope-${id}"]:checked`);
  const scope = scopeEl ? scopeEl.value : 'user';
  if (act === 'inject') {
    const r = unwrap(await api.inject(id, scope, scope === 'project' ? PROJECT_PATH : ''));
    if (r) { INJECTIONS = r.injections; toast(t('found', { n: 1 })); refreshAll().then(() => { loadPlatforms(); renderInjections(); }); }
  }
};

$('injectionList').onclick = async (e) => {
  const b = e.target.closest('button[data-remove-id]'); if (!b) return;
  const pid = b.dataset.removePid, id = b.dataset.removeId;
  const r = pid && id ? unwrap(await api.removeById(pid, id)) : null;
  if (r) { INJECTIONS = r.injections; toast(r.removed ? t('injected.removed') : t('removed.none')); refreshAll().then(() => { loadPlatforms(); renderInjections(); if (DISCOVERY) runDiscovery(); }); }
};

// 图书馆事件
$('libSearch').oninput = (e) => { LIB_SEARCH = e.target.value.trim(); renderLibrary(); };
$('libFilter').onclick = (e) => {
  const b = e.target.closest('.seg-btn'); if (!b) return;
  document.querySelectorAll('.seg-btn').forEach(x => x.classList.toggle('active', x === b));
  LIB_FILTER = b.dataset.filter; renderLibrary();
};
$('libraryGrid').onclick = (e) => {
  const op = e.target.closest('[data-open-file]');
  // 「打开文件」= 在文件资源管理器中定位到该路径（不打开文件内容）
  if (op) { e.stopPropagation(); api.reveal(op.dataset.openFile); return; }
  const book = e.target.closest('.book[data-rel]');
  if (book) openBook(book.dataset.rel);
};
$('btnRefresh').onclick = () => loadLibrary(BROWSE.rel);
$('btnGenAllCovers').onclick = generateAllCovers;

// 面包屑导航
$('crumbs').onclick = (e) => {
  const c = e.target.closest('.crumb');
  if (c) { LIB_SEARCH = ''; $('libSearch').value = ''; loadLibrary(c.dataset.rel); }
};
$('btnCrumbBack').onclick = () => {
  const parts = BROWSE.rel.split(/[\\/]/).filter(Boolean);
  parts.pop();
  LIB_SEARCH = ''; $('libSearch').value = '';
  loadLibrary(parts.join('\\'));
};

// 导入长期记忆事件
$('btnImportMemory').onclick = openMemoryModal;
$('memModalClose').onclick = hideMemoryModal;
$('memModalCancel').onclick = hideMemoryModal;
$('memModal').onclick = (e) => { if (e.target === $('memModal')) hideMemoryModal(); };
$('btnMemRescan').onclick = scanMemorySources;
$('memSourceList').onchange = updateMemImportButton;
$('btnMemSelectAll').onclick = () => { document.querySelectorAll('.mem-check').forEach(c => c.checked = true); updateMemImportButton(); };
$('btnMemSelectNone').onclick = () => { document.querySelectorAll('.mem-check').forEach(c => c.checked = false); updateMemImportButton(); };
$('btnMemImport').onclick = doMemoryImport;
$('btnMemConflicts').onclick = scanConflicts;

// 全文搜索事件
$('btnGlobalSearch').onclick = runGlobalSearch;
$('globalSearchInput').onkeydown = (e) => { if (e.key === 'Enter') runGlobalSearch(); };
$('searchResults').onclick = (e) => {
  const hit = e.target.closest('.search-hit[data-idx]');
  if (hit) openSearchHit(Number(hit.dataset.idx));
};

// 时间线事件
function refreshTimelineCurrent() {
  if (TIMELINE_MODE === 'map') loadMindMap(); else loadTimeline();
}
$('btnTimelineRefresh').onclick = refreshTimelineCurrent;
$('timelineLimit').onchange = refreshTimelineCurrent;
$('timelineBody').onclick = (e) => {
  const btn = e.target.closest('.tl-btn[data-act]');
  const item = e.target.closest('.tl-item[data-rel]');
  if (!item) return;
  const act = btn ? btn.dataset.act : 'open';
  if (act === 'locate') { e.stopPropagation(); api.reveal(item.dataset.rel); return; }
  if (act === 'rename') { e.stopPropagation(); openRenameDialog(item.dataset.rel); return; }
  openBook(item.dataset.rel, true);
};
// 时间线列表右键菜单
$('timelineBody').oncontextmenu = (e) => {
  const item = e.target.closest('.tl-item[data-rel]');
  if (!item) return;
  e.preventDefault(); e.stopPropagation();
  showCtxMenu(e.clientX, e.clientY, item.dataset.rel);
};

// Git 事件
$('btnGitRefresh').onclick = loadGitStatus;
$('btnGitInit').onclick = () => doGit('init');
$('btnGitCommit').onclick = () => doGit('commit', $('gitCommitMsg').value.trim());
$('btnGitRemote').onclick = () => doGit('remote', $('gitRemoteUrl').value.trim());
$('btnGitPull').onclick = () => doGit('pull');
$('btnGitPush').onclick = () => doGit('push');
$('btnGitSync').onclick = () => doGit('sync', $('gitCommitMsg').value.trim());
$('btnScanConflicts').onclick = scanConflicts;

// 命令面板事件
$('cmdInput').oninput = () => { CMD_INDEX = 0; renderCommands(); };
$('cmdInput').onkeydown = (e) => {
  if (e.key === 'ArrowDown') { e.preventDefault(); if (CMD_ITEMS.length) { CMD_INDEX = (CMD_INDEX + 1) % CMD_ITEMS.length; renderCommands(); } }
  else if (e.key === 'ArrowUp') { e.preventDefault(); if (CMD_ITEMS.length) { CMD_INDEX = (CMD_INDEX - 1 + CMD_ITEMS.length) % CMD_ITEMS.length; renderCommands(); } }
  else if (e.key === 'Enter') { e.preventDefault(); runCommand(); }
};
$('cmdList').onclick = (e) => {
  const item = e.target.closest('.cmd-item[data-idx]');
  if (item) runCommand(Number(item.dataset.idx));
};
$('cmdOverlay').onclick = (e) => { if (e.target === $('cmdOverlay')) closeCommandPalette(); };

$('btnPickRoot').onclick = async () => { const p = unwrap(await api.pickDir()); if (p) $('archiveRootInput').value = p; };
$('btnSaveRoot').onclick = async () => { const p = $('archiveRootInput').value.trim(); const d = unwrap(await api.setRoot(p)); if (d) { STATE = d; toast(t('set.rootOk')); refreshAll(); } };
$('btnResetRoot').onclick = async () => { const d = unwrap(await api.resetRoot()); if (d) { STATE = d; toast(t('set.rootReset')); refreshAll().then(fillSettings); } };
$('aboutList').onclick = (e) => { const a = e.target.closest('[data-doc]'); if (a) { e.preventDefault(); api.openExternal(a.dataset.doc); } };

// 封面设置事件
$('coverMode').onchange = toggleDreamliteFields;
$('btnCheckCoverEnv').onclick = checkCoverEnv;
$('btnSaveCoverConfig').onclick = saveCoverConfig;
$('btnPickDL').onclick = async () => { const p = unwrap(await api.pickDir()); if (p) $('dlRepo').value = p; };

// Markdown 编辑器事件
$('editorFileSelect').onchange = (e) => { if (EDITOR.dirty && !confirm(t('ed.confirmSwitch'))) { e.target.value = EDITOR.rel; return; } openEditorDoc(e.target.value || ''); };
$('editorInput').oninput = onEditorInput;
$('btnEditorSave').onclick = saveEditorDoc;
$('btnEditorNew').onclick = newEditorDoc;
$('btnEditorOpenFolder').onclick = () => { if (EDITOR.rel) api.reveal(EDITOR.rel); else toast(t('ed.noDoc')); };
document.querySelectorAll('#editorViewMode .seg-btn').forEach(b => b.onclick = () => setEditorMode(b.dataset.mode));
document.querySelectorAll('.etb[data-md]').forEach(b => b.onclick = () => applyMarkdown(b.dataset.md));

$('modalClose').onclick = hideModal; $('modalCancel').onclick = hideModal;
$('modal').onclick = (e) => { if (e.target === $('modal')) hideModal(); };

// 重命名弹窗事件
$('renameConfirm').onclick = confirmRename;
$('renameCancel').onclick = closeRenameDialog;
$('renameClose').onclick = closeRenameDialog;
$('renameInput').onkeydown = (e) => {
  if (e.key === 'Enter') { e.preventDefault(); confirmRename(); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeRenameDialog(); }
};

// 右键菜单事件
$('ctxMenu').onclick = (e) => {
  const btn = e.target.closest('.ctx-item[data-act]');
  if (!btn || !CTX_REL) return;
  const rel = CTX_REL, act = btn.dataset.act;
  hideCtxMenu();
  if (act === 'open') openBook(rel, true);
  else if (act === 'rename') openRenameDialog(rel);
  else if (act === 'locate') api.reveal(rel);
};
document.addEventListener('click', (e) => { if (!e.target.closest('#ctxMenu')) hideCtxMenu(); });

// 时间线 / 思维导图事件
document.querySelectorAll('#timelineMode .seg-btn').forEach(b => b.onclick = () => setTimelineMode(b.dataset.mode));
$('btnMapZoomIn').onclick = () => zoomMap(1.2);
$('btnMapZoomOut').onclick = () => zoomMap(1 / 1.2);
$('btnMapFit').onclick = fitMindMap;
initMindMapInteractions();

// CLI 模式事件
$('btnCliMode').onclick = () => { if ($('btnCliMode').classList.contains('active')) closeCliMode(); else openCliMode(); };
$('cliBtnBack').onclick = closeCliMode;
$('cliBtnClear').onclick = () => { $('cliOutput').innerHTML = ''; };
$('cliBtnQuick').onclick = cliToggleQuick;
$('cliBtnRun').onclick = () => { const v = $('cliInput').value; if (v.trim()) { runCliCommand(v); $('cliInput').value = ''; } };
$('cliInput').onkeydown = (e) => {
  if (e.key === 'Enter') { e.preventDefault(); const v = $('cliInput').value; if (v.trim()) { runCliCommand(v); $('cliInput').value = ''; } return; }
  if (e.key === 'ArrowUp') { e.preventDefault(); if (!CLI.history.length) return; CLI.idx = Math.max(0, CLI.idx - 1); $('cliInput').value = CLI.history[CLI.idx] || ''; return; }
  if (e.key === 'ArrowDown') { e.preventDefault(); if (!CLI.history.length) return; CLI.idx = Math.min(CLI.history.length, CLI.idx + 1); $('cliInput').value = CLI.history[CLI.idx] || ''; return; }
};

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!$('renameModal').classList.contains('hidden')) { closeRenameDialog(); return; }
    if (!$('ctxMenu').classList.contains('hidden')) { hideCtxMenu(); return; }
    if (!$('cmdOverlay').classList.contains('hidden')) closeCommandPalette();
    else if ($('btnCliMode').classList.contains('active')) closeCliMode();
    else hideMemoryModal();
  }
  // Ctrl/Cmd+K 打开命令面板
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if ($('cmdOverlay').classList.contains('hidden')) openCommandPalette();
    else closeCommandPalette();
    return;
  }
  // Ctrl/Cmd+S 保存（编辑器可见时）
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    if (!$('view-editor').classList.contains('hidden')) saveEditorDoc();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b' && !$('view-editor').classList.contains('hidden')) {
    e.preventDefault(); applyMarkdown('bold');
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'i' && !$('view-editor').classList.contains('hidden')) {
    e.preventDefault(); applyMarkdown('italic');
  }
  if (e.key === 'Tab' && !$('view-editor').classList.contains('hidden') && document.activeElement === $('editorInput')) {
    e.preventDefault();
    const ta = $('editorInput');
    ta.setRangeText('  ', ta.selectionStart, ta.selectionEnd, 'end');
    onEditorInput();
  }
});

(async function init() {
  await refreshAll();
  renderInjections();
  switchView('overview');
})();
