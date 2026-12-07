'use strict';
/* LiteCraft · 轻量 MC 启动器 前端（原生 JS，无框架） */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const human = b => {
  if (!Number.isFinite(b) || b <= 0) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'], i = Math.min(4, Math.floor(Math.log(b) / Math.log(1024)));
  return (b / 1024 ** i).toFixed(i === 0 ? 0 : 1) + ' ' + u[i];
};
const fmtDate = s => { try { return new Date(s).toISOString().slice(0, 10); } catch (_) { return String(s || '').slice(0, 10); } };
const fmtTime = s => { try { return new Date(s).toTimeString().slice(0, 8); } catch (_) { return ''; } };

const S = {
  mode: 'desktop', // 'desktop' | 'phone'（手机独立模式：不依赖电脑，导出 .mrpack 交给 PojavLauncher）
  config: {}, java: {}, installed: [], versions: [], latest: null, system: {},
  task: { status: 'idle' }, game: { running: false }, logs: [], mods: [],
  javaState: { status: 'idle' }, javaNeed: null, pendingLaunch: null, autoLaunchTries: 0,
  pendingPlay: null, // 手机端：点了启动但版本还没下载完，下载完成后自动进游戏
  verType: 'release', verQuery: '', verLimit: 60, port: 0,
  build: { mcVersion: '', loader: '', loaderVersion: '', mods: [] }, // 手机模式：当前整合包配方
  mirror: true,     // 下载源：true = 国内加速（BMCLAPI），false = 官方 CDN
  dl: { active: false, pct: 0, title: '', meta: '' },
  addon: {
    kind: 'mod', hits: [], total: 0, offset: 0, loading: false, loaded: false,
    task: { status: 'idle' }, packs: [], detail: null, lastStatus: 'idle'
  }
};

/* ---------------- 网络 ---------------- */
async function api(url, opts = {}) {
  const r = await fetch(url, {
    method: opts.method || 'GET',
    headers: opts.body ? { 'Content-Type': 'application/json' } : {},
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });
  const data = await r.json().catch(() => ({ ok: false, error: '响应解析失败' }));
  if (!r.ok || data.ok === false) throw new Error(data.error || `HTTP ${r.status}`);
  return data;
}
async function save(patch) {
  // 手机端没有电脑服务端，改动只存在本机，不能去请求 /api/config，否则会一直弹「保存失败」
  if (S.mode === 'phone') {
    S.config = Object.assign({}, S.config, patch);
    try { localStorage.setItem('lc_config', JSON.stringify(S.config)); } catch (e) {}
    if (patch.theme) document.documentElement.dataset.theme = patch.theme;
    renderSettings(); renderStatus(); renderHome(); renderShellBar();
    return;
  }
  try {
    const r = await api('/api/config', { method: 'POST', body: patch });
    S.config = r.config; S.java = r.java; S.system = r.system;
    renderStatus(); renderHome(); renderLaunchbar();
  } catch (e) { toast('error', '保存失败：' + e.message); }
}
function toast(type, msg) {
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.textContent = msg;
  $('#toast-wrap').appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transform = 'translateX(20px)'; el.style.transition = '.25s'; setTimeout(() => el.remove(), 260); }, 3600);
}
function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
  const ta = document.createElement('textarea');
  ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); } catch (_) {}
  ta.remove(); return Promise.resolve();
}

/* ---------------- 页面 ---------------- */
function go(page) {
  $$('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.page === page));
  $$('.page').forEach(p => p.classList.toggle('active', p.id === 'page-' + page));
  $('.content').scrollTop = 0;
  if (page === 'mods') loadMods();
  if (page === 'versions') { if (S.mode === 'phone') syncInstalled(); else renderInstalled(); }
  if (page === 'download') { if (S.mode === 'phone') syncInstalled(); else renderVersions(); }
  if (page === 'addons') {
    renderAddonFilters(); renderAddonProgress(); renderPacks();
    if (!S.addon.loaded) addonSearch(false); else renderAddons();
    loadPacks();
  }
}

/* ---------------- 渲染 ---------------- */
function taskStatusText() {
  const at = (S.addon && S.addon.task) || {};
  if (at.status === 'running') return `资源下载 ${at.percent || 0}%`;
  const js = S.javaState || {};
  if (js.status === 'running') return `安装 Java ${js.major || ''} ${js.percent || 0}%`;
  const t = S.task || {};
  if (t.status === 'running') return `下载中 ${t.done}/${t.total}`;
  if (t.status === 'done') return '下载完成';
  return '空闲';
}
function renderStatus() {
  const j = S.java || {};
  $('#pill-java').textContent = j.found ? `Java ${j.version}` : '未检测到 Java';
  $('#pill-java').className = 'pill pill-java ' + (j.found ? 'ok' : 'bad');
  $('#status-java').textContent = j.found ? `Java ${j.version}` : '未检测到 Java';
  $('#dot-java').className = 'dot ' + (j.found ? 'ok' : 'bad');
  const src = S.config.downloadSource === 'mirror' ? 'BMCLAPI 镜像' : 'Mojang 官方源';
  $('#pill-source').textContent = src;
  $('#status-source').textContent = src;
  $('#status-count').textContent = `${S.installed.length} 个版本`;
  $('#nav-count').textContent = S.installed.length;
  $('#status-disk').textContent = S.system.diskFree ? `磁盘可用 ${human(S.system.diskFree)}` : '—';
  $('#status-task').textContent = taskStatusText();
}

function renderHome() {
  const hour = new Date().getHours();
  const hi = hour < 6 ? '夜深了' : hour < 11 ? '早上好' : hour < 14 ? '中午好' : hour < 18 ? '下午好' : '晚上好';
  $('#greeting').textContent = `${hi}，${S.config.username || 'Player'}`;
  $('#avatar').textContent = (S.config.username || 'P')[0].toUpperCase();
  $('#account-name').textContent = S.config.username || 'Player';
  $('#stat-versions').textContent = S.installed.length;
  $('#stat-mods').textContent = S.mods.length;
  $('#stat-latest').textContent = (S.latest && S.latest.release) || '—';
  $('#stat-mem').textContent = ((Number(S.config.memory) || 4096) / 1024).toFixed(1).replace('.0', '') + ' GB';

  const id = S.config.selectedVersion;
  const inst = S.installed.find(v => v.id === id);
  const cv = $('#current-version');
  if (!inst) { cv.innerHTML = '<div class="empty-mini">尚未选择版本，去「下载游戏」安装一个吧</div>'; }
  else {
    cv.innerHTML = `<div class="cv-main"><div class="cv-icon">⛏</div><div class="cv-info"><b>${esc(inst.id)}</b><div>${inst.jar ? '游戏文件完整' : '主文件缺失，建议补全下载'} · ${fmtDate(inst.releaseTime)}</div></div></div>
      <div class="cv-tags">${inst.pack ? `<span style="background:var(--green-soft);color:var(--green)">整合包 · ${esc(inst.pack.title)}</span>` : `<span>${esc(inst.type)}</span>`}<span>${inst.javaVersion ? 'Java ' + inst.javaVersion : 'Java 8'}</span><span>${human(inst.size)}</span><span>${S.config.versionIsolation ? '版本隔离' : '共享目录'}</span></div>`;
  }
  renderRecentLog();
}
function renderRecentLog() {
  const recent = S.logs.slice(-5).reverse();
  $('#recent-log').innerHTML = recent.length ? recent.map(l =>
    `<div class="rl-item"><i></i><time>${fmtTime(l.time)}</time><span title="${esc(l.text)}">${esc(l.text)}</span></div>`).join('')
    : '<div class="empty-mini">暂无运行记录</div>';
}

function renderLaunchbar() {
  const sel = $('#launch-version');
  const cur = S.config.selectedVersion;
  sel.innerHTML = S.installed.length
    ? S.installed.map(v => `<option value="${esc(v.id)}" ${v.id === cur ? 'selected' : ''}>${esc(v.id)}</option>`).join('')
    : '<option value="">未安装版本</option>';
  const inst = S.installed.find(v => v.id === cur);
  $('#launch-meta').textContent = inst ? `${inst.javaVersion ? 'Java ' + inst.javaVersion : 'Java 8'} · ${human(inst.size)} · 内存 ${S.config.memory} MB` : '先安装一个版本吧';
  $('#mods-version').innerHTML = sel.innerHTML;
  const btn = $('#btn-launch');
  if (S.game.running) {
    btn.classList.add('danger');
    btn.innerHTML = '<svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/></svg><span>结束游戏</span>';
  } else {
    btn.classList.remove('danger');
    btn.innerHTML = '<svg viewBox="0 0 24 24"><path d="m8 5 11 7-11 7z" fill="currentColor" stroke="none"/></svg><span>启动游戏</span>';
  }
}

function renderVersions() {
  const q = S.verQuery.trim().toLowerCase();
  let list = S.versions.filter(v => {
    if (S.verType === 'installed') return v.installed;
    if (S.verType === 'old_beta') return v.type === 'old_beta' || v.type === 'old_alpha';
    return v.type === S.verType;
  });
  if (q) list = list.filter(v => v.id.toLowerCase().includes(q));
  const shown = list.slice(0, S.verLimit);
  const box = $('#version-list');
  if (!shown.length) { box.innerHTML = '<div class="loading">没有匹配的版本</div>'; $('#list-more').hidden = true; return; }
  const icon = v => v.type === 'snapshot' ? '⌁' : (v.type === 'old_beta' || v.type === 'old_alpha') ? '⌘' : '▣';
  const cls = v => v.type === 'snapshot' ? 'snap' : (v.type === 'old_beta' || v.type === 'old_alpha') ? 'old' : '';
  box.innerHTML = shown.map(v => {
    const cur = shellVersion();
    const isCur = v.id === cur;
    const inst = !!v.installed;
    let label, attr;
    if (S.mode === 'phone') {
      // 手机端：已下载的版本要能直接启动 / 设为当前，不能只显示「选为基准」
      if (inst && isCur) { label = '▶ 启动'; attr = 'data-playsh="' + esc(v.id) + '"'; }
      else if (inst) { label = '设为当前'; attr = 'data-pick="' + esc(v.id) + '"'; }
      else if (isShellMode()) { label = '下载'; attr = 'data-install="' + esc(v.id) + '"'; }
      else { label = isCur ? '✓ 已选基准' : '选为基准'; attr = 'data-install="' + esc(v.id) + '"'; }
    } else {
      label = inst ? '补全 / 重装' : '下载';
      attr = 'data-install="' + esc(v.id) + '"';
    }
    // 手机端把「能跑」和「跑不起来」的原因直接标在列表里，不用等启动失败才知道
    let tagExtra = '';
    if (S.mode === 'phone') {
      if (v.id === PHONE_FRIENDLY[1] && !inst) tagExtra = '<span class="vtag" style="background:var(--green-soft);color:var(--green)">手机推荐</span>';
      else if (/^2[6-9]\./.test(v.id)) tagExtra = '<span class="vtag" style="background:var(--card-2);color:var(--muted)" title="需要 Vulkan 1.2，老显卡进不去">需 Vulkan 1.2</span>';
    }
    return `<div class="vrow ${S.mode === 'phone' && isCur ? 'base' : ''}">
    <div class="vicon ${cls(v)}">${icon(v)}</div>
    <div class="vinfo"><b>${esc(v.id)}</b><div>${fmtDate(v.releaseTime)} · ${esc(v.type)}</div></div>
    ${v.id === S.latest?.release ? '<span class="vtag latest">最新正式版</span>' : ''}
    ${inst ? '<span class="vtag installed">已安装</span>' : ''}
    ${tagExtra}
    <button class="btn ghost small" ${attr}>${label}</button>
  </div>`;
  }).join('');
  $('#list-more').hidden = list.length <= S.verLimit;
  $('#btn-more').textContent = `显示更多版本（还有 ${list.length - S.verLimit} 个）`;
}

function renderInstalled() {
  const box = $('#installed-list');
  if (!S.installed.length) {
    box.innerHTML = `<div class="empty-state" style="grid-column:1/-1"><svg viewBox="0 0 24 24"><path d="m12 3 9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5"/></svg><b>还没有安装任何版本</b><span>前往「下载游戏」选择版本安装</span><div style="margin-top:18px"><button class="btn primary" data-go="download">去下载游戏</button></div></div>`;
    return;
  }
  box.innerHTML = S.installed.map(v => `<div class="inst-card ${v.id === S.config.selectedVersion ? 'selected' : ''}">
    <div class="inst-top"><div class="cv-icon" style="width:40px;height:40px;font-size:17px">${v.pack ? '▣' : '⛏'}</div><div><b>${esc(v.id)}</b><div style="font-size:11.5px;color:var(--muted);margin-top:3px">${v.pack ? esc(v.pack.title) + ' · ' + (v.pack.modCount || 0) + ' 个模组' : (v.jar ? '可启动' : '主文件缺失')}</div></div></div>
    <div class="inst-meta">${v.pack ? `<span style="background:var(--green-soft);color:var(--green)">整合包 · ${esc(v.pack.loader || '原版')}</span>` : `<span>${esc(v.type)}</span>`}<span>${v.javaVersion ? 'Java ' + v.javaVersion : 'Java 8'}</span><span>${human(v.size)}</span><span>${fmtDate(v.releaseTime)}</span></div>
    <div class="inst-actions">
      <button class="btn ghost small" data-select="${esc(v.id)}">设为当前</button>
      ${S.mode === 'phone'
        ? `<button class="btn ghost small" data-playsh="${esc(v.id)}">启动</button><button class="btn ghost small" data-path="version">文件夹</button>`
        : `<button class="btn ghost small" data-launch="${esc(v.id)}">启动</button><button class="btn ghost small" data-openver="${esc(v.id)}">文件夹</button><button class="btn ghost small" data-pv="${esc(v.id)}" title="只为这个版本设置内存和 JVM 参数">⚙ 参数</button>`}
      <button class="btn ghost small" data-del="${esc(v.id)}" style="color:var(--red)">删除</button>
    </div>
  </div>`).join('');
  renderStorage();
}

function renderMods() {
  const box = $('#mods-list');
  if (!S.mods.length) {
    box.innerHTML = '<div class="empty-state"><svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h16"/></svg><b>这里还没有模组</b><span>把 .jar 文件放入 mods 文件夹后点击刷新</span></div>';
    return;
  }
  box.innerHTML = S.mods.map(m => `<div class="mod-row ${m.enabled ? '' : 'off'}">
    <div class="mod-ico">◆</div>
    <div class="mod-name"><b>${esc(m.name)}</b><span>${human(m.size)} · ${m.enabled ? '已启用' : '已禁用'}</span></div>
    <label class="switch"><input type="checkbox" data-modtoggle="${esc(m.file)}" ${m.enabled ? 'checked' : ''}><i></i></label>
    <button class="icon-btn" data-moddel="${esc(m.file)}" title="删除" style="color:var(--red)">✕</button>
  </div>`).join('');
}

function renderProgress() {
  const t = S.task, box = $('#download-progress');
  if (!t || t.status === 'idle') { box.hidden = true; return; }
  box.hidden = false;
  const pct = t.bytesTotal ? Math.min(100, (t.bytesDone / t.bytesTotal) * 100) : (t.total ? Math.min(100, (t.done / t.total) * 100) : 0);
  $('#dp-phase').textContent = t.phase || '处理中';
  $('#dp-msg').textContent = t.message || '';
  $('#dp-fill').style.width = pct.toFixed(1) + '%';
  $('#dp-count').textContent = `${t.done || 0} / ${t.total || 0} 文件${t.failed ? ` · 失败 ${t.failed}` : ''}`;
  $('#dp-bytes').textContent = `${human(t.bytesDone || 0)} / ${human(t.bytesTotal || 0)} · ${pct.toFixed(1)}%`;
  $('#dp-speed').textContent = human(t.speed || 0) + '/s';
  const rest = t.speed > 0 && t.bytesTotal ? (t.bytesTotal - t.bytesDone) / t.speed : 0;
  $('#dp-eta').textContent = t.status === 'running' && rest > 0 ? `剩余约 ${rest > 3600 ? (rest / 3600).toFixed(1) + ' 小时' : rest > 60 ? Math.ceil(rest / 60) + ' 分钟' : Math.ceil(rest) + ' 秒'}` : '—';
  $('#dp-current').textContent = t.current || '—';
  $('#btn-cancel-download').textContent = t.status === 'running' ? '取消下载' : '关闭进度';
}

function renderSettings() {
  renderAccount();
  const c = S.config;
  if (!c || !Object.keys(c).length) return;
  // SSE 推来的 config 事件会重绘设置页；正在输入的框不要覆盖，否则打字会被打断
  const set = (id, val) => {
    const el = $(id);
    if (!el || el === document.activeElement) return;
    if (el.type === 'checkbox') el.checked = !!val; else el.value = val ?? '';
  };
  set('#cfg-javaPath', c.javaPath); set('#cfg-gameDir', c.gameDir);
  set('#cfg-memory', c.memory); set('#cfg-jvmArgs', c.jvmArgs); set('#cfg-width', c.width); set('#cfg-height', c.height);
  set('#cfg-server', c.server); set('#cfg-downloadSource', c.downloadSource); set('#cfg-concurrency', c.concurrency);
  set('#cfg-includeAssets', c.includeAssets); set('#cfg-theme', c.theme); set('#cfg-versionIsolation', c.versionIsolation);
  set('#cfg-fullscreen', c.fullscreen);
  set('#cfg-autoInstallJava', c.autoInstallJava !== false);
  // 手机端没有 Java / 游戏目录这些卡片，后面的 PC 专属渲染直接跳过
  if (S.mode === 'phone') return;
  if (S.javaNeed && S.javaNeed.major) {
    const opt = [...$('#java-major').options].find(o => Number(o.value) === S.javaNeed.major);
    if (opt) $('#java-major').value = opt.value;
  }
  $('#mem-label').textContent = c.memory + ' MB';
  $('#con-label').textContent = c.concurrency;
  // gameDirExists 来自 /api/system，不在 config 对象里，以前这行永远取到 undefined
  $('#dir-hint').textContent = `当前目录：${c.gameDir}${(S.system && S.system.gameDirExists === false) ? '（尚不存在，首次下载时自动创建）' : ''}`;
  $('#ram-hint').textContent = S.system.ram ? `物理内存 ${human(S.system.ram)}，当前可用 ${human(S.system.freeRam)}。一般建议分配 2~6 GB。` : '';
  const j = S.java || {};
  const rts = j.runtimes || [];
  const need = S.javaNeed;
  $('#java-badge').textContent = j.found ? '已就绪' : '自动安装中';
  $('#java-badge').className = 'badge ' + (j.found ? 'ok' : 'bad');
  $('#java-status').className = 'java-status ' + (j.found ? 'ok' : 'bad');
  $('#java-status').innerHTML = j.found
    ? `✔ Java <b>${esc(j.version)}</b> 可用<br><span style="opacity:.85">${esc(j.path)}</span><br><span style="opacity:.75">来源：${esc(j.source || '自动检测')} · 启动器自带运行时 ${rts.length} 个</span>` +
      (j.pathInvalid ? `<br><span style="opacity:.75">上面填的 java.exe 路径不存在，已自动改用检测到的这个；留空即可</span>` : '') +
      (need ? `<br><span style="opacity:.75">当前版本 ${esc(need.id)} 需要 Java ${need.major}：${need.available ? '已匹配 ✔' : '启动时会按需自动安装'}</span>` : '')
    : '✘ 未检测到 Java。启动器会自动下载安装 Temurin JRE，也可在下方手动选择版本安装。';
}

/* Java 自动安装状态 */
function renderJava() {
  const st = S.javaState || { status: 'idle' };
  const running = st.status === 'running';
  const showPanel = running || st.status === 'error' || st.status === 'cancelled';
  const banner = $('#java-banner');
  banner.hidden = !running;
  if (running) {
    $('#jb-title').textContent = `正在自动安装 Java ${st.major || ''}…`;
    $('#jb-msg').textContent = st.message || '首次运行会自动下载对应版本的 Java 运行时';
    $('#jb-fill').style.width = (st.percent || 0) + '%';
    $('#jb-pct').textContent = (st.percent || 0) + '%';
  }
  const panel = $('#java-progress');
  panel.hidden = !showPanel;
  panel.classList.toggle('error', st.status === 'error' || st.status === 'cancelled');
  if (showPanel) {
    $('#jp-phase').textContent = st.phase || st.status;
    $('#jp-pct').textContent = (st.percent || 0) + '%';
    $('#jp-fill').style.width = (st.percent || 0) + '%';
    $('#jp-msg').textContent = st.message || '';
    $('#btn-java-cancel').hidden = !running;
  }
  const rts = (S.java && S.java.runtimes) || [];
  $('#runtime-list').innerHTML = rts.length
    ? rts.map(r => `<span class="runtime-chip" title="${esc(r.path)}"><i></i>Java ${r.major} · ${esc(r.version || '')}</span>`).join('')
    : '<span class="runtime-empty">暂无自带运行时，缺少 Java 时会自动下载</span>';
  $('#status-task').textContent = taskStatusText();
}

/* ---------------- 数据加载 ---------------- */
async function bootstrap() {
  S.mode = await (window.PWA ? PWA.detectMode() : Promise.resolve('desktop'));
  if (S.mode === 'phone') return bootstrapPhone();
  const r = await api('/api/bootstrap');
  S.config = r.config; S.java = r.java; S.installed = r.installed;
  S.task = r.task; S.game = r.game; S.system = r.system; S.port = r.port;
  S.javaState = (r.java && r.java.state) || { status: 'idle' };
  S.addon.task = r.addon || { status: 'idle' };
  S.addon.lastStatus = S.addon.task.status || 'idle';
  S.addon.packs = r.packs || [];
  S.account = accountGet();
  document.documentElement.dataset.theme = S.config.theme || 'light';
  renderAll(); loadVersions(); loadMods(); refreshJavaNeed();
  connectEvents();
}

/* 手机独立模式：纯前端，不依赖电脑服务端 */
async function bootstrapPhone() {
  document.body.classList.add('mode-phone');
  initShellBar();
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('lc_config') || '{}') || {}; } catch (e) {}
  S.config = Object.assign({ username: 'Player', theme: 'light', memory: 4096, selectedVersion: '' }, saved);
  S.account = accountGet();
  S.java = {}; S.installed = []; S.mods = []; S.javaState = { status: 'idle' };
  document.documentElement.dataset.theme = S.config.theme || 'light';
  if (!isShellMode()) showPhoneModeBanner();
  syncInstalled(false); // 先从磁盘读出真正下载好的版本，首页 / 版本页才不会显示 0
  renderAll();
  try {
    const m = await PWA.mojangManifest();
    S.versions = m.versions.slice(); // Mojang 清单本身就是新版本靠前，不要再反一次
    S.latest = m.latest;
    S.verType = 'release';
    // 新手机第一次打开：默认基准选兼容性好的版本，别直接把不能跑的 26.x 推给用户
    if (!S.build.mcVersion) {
      const compat = PHONE_FRIENDLY.map(id => S.versions.find(v => v.id === id)).find(Boolean);
      const rel = S.versions.find(v => v.type === 'release');
      if (compat) S.build.mcVersion = compat.id;
      else if (rel) S.build.mcVersion = rel.id;
    }
    syncInstalled(false); // 清单被替换后重新打「已安装」标记
    renderAll(); renderVersions(); renderShellBar(); layoutBottomInset();
    if (m.source === 'cache') toast('warn', '网络不太顺畅，先用上次缓存的版本清单；可以点「刷新清单」重试');
  } catch (e) {
    // 不再只留一行报错：给一个能点的重试按钮，弱网下不用杀进程重开
    $('#version-list').innerHTML = `<div class="loading">版本清单加载失败：${esc(e.message)}
      <div style="margin-top:10px"><button class="btn ghost small" data-retry-versions>重试</button></div></div>`;
    toast('error', '版本清单加载失败：' + e.message);
  }
  A.kind = 'mod';
  renderAddonFilters();
  // 不在启动时就去搜索 Modrinth：国内网络经常连不上它，会在首页弹一条
  // 「搜索失败」让人以为启动器坏了；等用户真的打开「资源下载」页再请求。
  renderBuildFab();
  // 上次启动引擎报的错（另一进程写的），回到界面就提示一次
  setTimeout(engineDiagCheck, 700);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) setTimeout(engineDiagCheck, 500);
  });
  window.addEventListener('focus', () => setTimeout(engineDiagCheck, 500));
}

/* 手机模式横幅 */
function showPhoneModeBanner() {
  const b = document.getElementById('phone-mode-banner');
  if (b) b.hidden = false;
}

/* 内置引擎模式（LiteCraft APK）：界面全部归 LiteCraft，引擎只在后台下载与启动 */
function isShellMode() {
  return !!(window.LiteCraftBridge && typeof window.LiteCraftBridge.launchGame === 'function');
}
/* 手机端兼容性好的版本：MC 26.x 起改用 renderpearl，老 GPU（如 Mali-G51，
   只有 Vulkan 1.0）OpenGL / Vulkan 两个后端都进不去；1.20.1 已真机验证能进主菜单 */
const PHONE_FRIENDLY = ['1.21.1', '1.20.1', '1.19.2', '1.16.5'];

function shellVersion() {
  // 已经下载好的当前版本优先；其次是用户选的下载基准；最后才是清单最新正式版
  const sel = S.config && S.config.selectedVersion;
  if (sel && (S.installed || []).some(v => v.id === sel)) return sel;
  if (S.build.mcVersion) return S.build.mcVersion;
  const rel = (S.versions || []).find(v => v.type === 'release');
  return rel ? rel.id : '';
}

/* ---------------- 手机端「已安装版本」同步 ----------------
   手机没有电脑服务端，以前 bootstrapPhone 把 S.installed 写死成空数组，
   于是首页显示 0 个版本、版本页空白、下载页「已安装」分类也永远空。
   统一由原生桥扫描 versions/ 目录，任何状态变化后重新同步。 */
function phoneInstalled() {
  try {
    const b = window.LiteCraftBridge;
    if (b && typeof b.installedVersions === 'function') {
      const list = JSON.parse(b.installedVersions() || '[]');
      if (Array.isArray(list)) return list;
    }
  } catch (e) {}
  return null; // 桥不可用（电脑端 / 旧 APK）：别把已有数据清掉
}
function applyInstalled(list) {
  S.installed = list;
  const known = new Set(S.versions.map(v => v.id));
  // 清单里没有的本地版本（Forge / Fabric / 自定义）也补进去，「已安装」筛选才看得到
  for (const v of list) {
    if (!known.has(v.id)) {
      S.versions.push({ id: v.id, type: v.type || 'release', releaseTime: v.releaseTime || '', installed: true, localOnly: true });
      known.add(v.id);
    }
  }
  for (const v of S.versions) v.installed = list.some(x => x.id === v.id);
  const cur = S.config.selectedVersion;
  // 当前版本为空、或已彻底失效时才自动落到第一个已安装版本；
  // 用户刚选了一个「待下载」版本时必须保留，否则一下载就被改回旧版本
  if (list.length && (!cur || (!list.some(x => x.id === cur) && !known.has(cur)))) {
    // 多个已安装版本时优先落到手机上能跑的那个，别默认跳到 26.x 白等一次
    const friendly = PHONE_FRIENDLY.map(id => list.find(v => v.id === id)).find(Boolean);
    const pick = friendly || list[0];
    S.config.selectedVersion = pick.id;
    try { localStorage.setItem('lc_config', JSON.stringify(S.config)); } catch (e) {}
    if (!S.build.mcVersion) S.build.mcVersion = pick.id;
  }
}
function syncInstalled(redraw) {
  if (S.mode !== 'phone') return;
  const list = phoneInstalled();
  if (!list) return;
  applyInstalled(list);
  if (redraw === false) return;
  renderAll(); renderVersions(); renderShellBar();
  try { renderAddonFilters(); } catch (e) {}
}
/* 手机端统一启动入口：版本卡片、下载页、底栏都走这里，避免误调电脑端 /api/launch */
function shellLaunch(v) {
  const acc = accountGet();
  if (!acc || !acc.name) { openLoginModal(); return; }
  if (!bridgeHasVersion(v)) {
    // 记住「用户其实是要玩」，下载完成回调里会自动启动，不用再点一次
    S.pendingPlay = v;
    toast('warn', v + ' 还没下载好，先下载本体；下完会自动启动');
    startVersionDownload(v);
    return;
  }
  S.pendingPlay = null;
  try {
    try { if (window.LiteCraftBridge.clearLastError) window.LiteCraftBridge.clearLastError(); } catch (e) {}
    if (/^2[6-9]\./.test(v)) toast('warn', v + ' 需要 Vulkan 1.2，老显卡可能进不去；1.20.1 已在这台手机验证可玩');
    window.LiteCraftBridge.launchGame(v, acc.name);
    toast('info', '正在启动 ' + v + '（' + acc.name + '）…');
    setTimeout(function () { syncInstalled(false); }, 1500);
  } catch (e) { toast('error', '启动失败：' + e.message); }
}
function shellUser() {
  const a = S.account || accountGet();
  return (a && a.name) ? a.name : 'Player';
}

/* ---------------- 账户：离线 / 正版（电脑端与手机端同一套界面） ---------------- */
const MS_AUTH_URL = 'https://login.live.com/oauth20_authorize.srf?client_id=00000000402b5328'
  + '&response_type=code&scope=service%3A%3Auser.auth.xboxlive.com%3A%3AMBI_SSL'
  + '&redirect_url=https%3A%2F%2Flogin.live.com%2Foauth20_desktop.srf';

function accountGet() {
  if (S.mode === 'phone') {
    try {
      const raw = localStorage.getItem('lc_account');
      if (raw) { const a = JSON.parse(raw); if (a && a.name) return a; }
    } catch (e) {}
    let n = 'Player';
    try { n = localStorage.getItem('lc_username') || 'Player'; } catch (e) {}
    return { type: 'offline', name: n };
  }
  const a = (S.config && S.config.account) || null;
  if (a && a.name) return a;
  return { type: 'offline', name: (S.config && S.config.username) || 'Player' };
}
function accountApply(a) {
  S.account = a;
  if (S.mode === 'phone') {
    try {
      localStorage.setItem('lc_account', JSON.stringify(a));
      localStorage.setItem('lc_username', a.name);
    } catch (e) {}
  }
  renderAccount();
  renderShellBar();
}
function renderAccount() {
  if (!document.getElementById('acct-name')) return;
  const a = accountGet();
  const isMs = a.type === 'msa';
  const av = $('#acct-avatar');
  if (av) { av.textContent = (a.name || '?').charAt(0); av.className = 'acct-avatar' + (isMs ? ' msa' : ''); }
  const nm = $('#acct-name'); if (nm) nm.textContent = a.name || 'Player';
  const tp = $('#acct-type');
  if (tp) tp.textContent = isMs ? '正版登录 · 可进正版服务器' : '离线登录 · 仅单机与局域网';
  const bd = $('#acct-badge');
  if (bd) { bd.textContent = isMs ? '正版' : '离线'; bd.className = 'badge ' + (isMs ? 'msa' : 'offline'); }
  const hint = $('#acct-hint');
  if (hint) hint.textContent = isMs
    ? '已用微软账号登录，启动时会带上正版凭据，皮肤与联机都正常。'
    : '离线账号随便填名字就能玩单机；要和别人联机进正版服务器，用「正版登录」。';
  // 左侧栏底部那块
  const an = document.getElementById('account-name');
  if (an) an.textContent = a.name || 'Player';
  const at = document.getElementById('account-type');
  if (at) at.textContent = isMs ? '正版账号 · 单击切换' : '离线账户 · 单击登录';
  const av2 = document.getElementById('avatar');
  if (av2) av2.textContent = (a.name || '?').charAt(0);
}
function parseMsCode(text) {
  const s = String(text || '').trim();
  if (!s) return '';
  const m = s.match(/[?&]code=([^&\s#]+)/);
  if (m) { try { return decodeURIComponent(m[1]); } catch (e) { return m[1]; } }
  if (/^M\.[A-Za-z0-9._-]{20,}$/.test(s)) return s;
  return '';
}
function openMsAuthUrl() {
  try {
    const a = document.createElement('a');
    a.href = MS_AUTH_URL; a.target = '_blank'; a.rel = 'noopener';
    document.body.appendChild(a); a.click(); a.remove();
    return true;
  } catch (e) { return false; }
}
function setLoginMsg(id, text, cls) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = text || '';
  el.className = 'login-msg' + (cls ? ' ' + cls : '');
}
function openLoginModal() {
  const a = accountGet();
  const isMs = a.type === 'msa';
  const phone = S.mode === 'phone';
  const canMsLogin = !phone || isShellMode();
  const paneMs = !canMsLogin
    ? '<p class="hint">网页版没有内置登录通道，请用桌面上的 LiteCraft 安装包登录正版账号。</p>'
    : (phone ? `
      <p class="hint">点下面的按钮，会在 LiteCraft 里打开微软官方登录页，登录完自动关掉回来。</p>
      <button class="btn primary" id="btn-ms-open">打开微软登录页</button>
      <div class="login-bar"><div class="bar"><div class="bar-fill" id="ms-fill" style="width:0"></div></div></div>
      <div class="login-msg" id="login-msg-msa">尚未开始</div>` : `
      <ol class="login-steps">
        <li>点下面按钮，用浏览器打开微软登录页，输入你的 Minecraft 账号。</li>
        <li>登录完成后地址栏会跳到 <code>https://login.live.com/oauth20_desktop.srf?code=...</code>（页面可能是空白，正常）。</li>
        <li>把地址栏整条链接复制下来，粘到下面的框里，点「完成登录」。</li>
      </ol>
      <button class="btn primary" id="btn-ms-open">打开微软登录页</button>
      <label class="field" style="margin-top:12px"><span>粘贴回调链接（或只粘 code 后面那串）</span>
        <textarea class="login-code" id="ms-code" placeholder="https://login.live.com/oauth20_desktop.srf?code=M.C5..."></textarea></label>
      <div class="login-msg" id="login-msg-msa"></div>
      <div class="login-foot"><button class="btn ghost" data-modal-close>取消</button>
        <button class="btn primary" id="btn-ms-go">完成登录</button></div>`);

  showModal(`<div class="modal-head"><h3>登录</h3><button class="icon-btn" data-modal-close>✕</button></div>
    <div class="modal-body">
      <div class="login-now">
        <div class="acct-avatar ${isMs ? 'msa' : ''}">${esc((a.name || '?').charAt(0))}</div>
        <div><b>${esc(a.name || 'Player')}</b><span>${isMs ? '正版账号' : '离线账号'}</span></div>
        ${isMs ? '<button class="btn ghost small" id="btn-logout">退出登录</button>' : ''}
      </div>
      <div class="login-tabs">
        <button class="ltab ${isMs ? '' : 'active'}" data-ltab="offline" type="button">离线登录</button>
        <button class="ltab ${isMs ? 'active' : ''}" data-ltab="msa" type="button">正版登录</button>
      </div>
      <div class="login-pane" id="lpane-offline" ${isMs ? 'hidden' : ''}>
        <label class="field"><span>玩家名（3-16 位字母、数字、下划线）</span>
          <input id="login-name" type="text" maxlength="16" value="${esc(isMs ? '' : a.name)}" placeholder="Steve"></label>
        <p class="hint">离线账号只适用于单机与局域网：能装模组、能开存档，但进不了正版验证的服务器。</p>
        <div class="login-msg" id="login-msg-offline"></div>
        <div class="login-foot"><button class="btn ghost" data-modal-close>取消</button>
          <button class="btn primary" id="btn-offline-go">用这个账号</button></div>
      </div>
      <div class="login-pane" id="lpane-msa" ${isMs ? '' : 'hidden'}>${paneMs}</div>
    </div>`);

  // 切换登录方式
  const tabs = document.querySelectorAll('.ltab');
  for (let i = 0; i < tabs.length; i++) {
    tabs[i].addEventListener('click', function () {
      const k = this.getAttribute('data-ltab');
      for (let j = 0; j < tabs.length; j++) tabs[j].classList.toggle('active', tabs[j] === this);
      const off = document.getElementById('lpane-offline');
      const ms = document.getElementById('lpane-msa');
      if (off) off.hidden = k !== 'offline';
      if (ms) ms.hidden = k !== 'msa';
    });
  }

  // 离线
  const goOff = document.getElementById('btn-offline-go');
  if (goOff) goOff.addEventListener('click', function () {
    const inp = document.getElementById('login-name');
    let name = String(inp ? inp.value : '').trim();
    if (!/^[A-Za-z0-9_]{3,16}$/.test(name)) {
      setLoginMsg('login-msg-offline', '玩家名只能用字母、数字、下划线，长度 3-16 位', 'err');
      return;
    }
    if (S.mode === 'phone') {
      accountApply({ type: 'offline', name: name });
      closeModal(); toast('ok', '已切换到离线账号：' + name); return;
    }
    api('/api/auth/offline', { method: 'POST', body: { name: name } })
      .then(function (r) {
        const acc = r.account; S.config.account = acc; accountApply(acc);
        closeModal(); toast('ok', '已切换到离线账号：' + name);
      })
      .catch(function (e) { setLoginMsg('login-msg-offline', '切换失败：' + e.message, 'err'); });
  });

  // 正版：打开登录页
  const openBtn = document.getElementById('btn-ms-open');
  if (openBtn) openBtn.addEventListener('click', function () {
    if (phone) {
      try {
        window.LiteCraftBridge.msLogin();
        setLoginMsg('login-msg-msa', '已打开微软登录页，登录完会自动回来…');
        setTimeout(function () { if (!(S.account && S.account.type === 'msa')) setLoginMsg('login-msg-msa', '如果登录页没弹出来，退出重进再试一次。', 'err'); }, 90000);
      } catch (e) {
        setLoginMsg('login-msg-msa', '打不开登录页：' + e.message, 'err');
      }
      return;
    }
    if (!openMsAuthUrl()) { setLoginMsg('login-msg-msa', '浏览器没能打开，请手动复制这条链接：' + MS_AUTH_URL, 'err'); return; }
    setLoginMsg('login-msg-msa', '已在浏览器打开微软登录页，登录完成后把地址栏链接粘到上面。');
  });

  // 正版：电脑端提交回调
  const goMs = document.getElementById('btn-ms-go');
  if (goMs) goMs.addEventListener('click', function () {
    const ta = document.getElementById('ms-code');
    const raw = String(ta ? ta.value : '');
    if (/error=/.test(raw)) { setLoginMsg('login-msg-msa', '微软返回了错误（可能点了取消）。请重新登录一次。', 'err'); return; }
    const code = parseMsCode(raw);
    if (!code) { setLoginMsg('login-msg-msa', '没识别出 code，请把地址栏那一整条链接粘进来', 'err'); return; }
    goMs.disabled = true; goMs.textContent = '正在验证…';
    setLoginMsg('login-msg-msa', '正在向微软验证，请稍候（约 3-10 秒）…');
    api('/api/auth/microsoft', { method: 'POST', body: { code: code } })
      .then(function (r) {
        S.config.account = r.account; accountApply(r.account);
        closeModal(); toast('ok', '正版登录成功：' + r.account.name);
      })
      .catch(function (e) {
        goMs.disabled = false; goMs.textContent = '完成登录';
        setLoginMsg('login-msg-msa', '登录失败：' + e.message, 'err');
      });
  });

  // 退出登录
  const outBtn = document.getElementById('btn-logout');
  if (outBtn) outBtn.addEventListener('click', function () {
    const back = { type: 'offline', name: 'Player' };
    if (S.mode === 'phone') {
      try { if (window.LiteCraftBridge && window.LiteCraftBridge.logoutMs) window.LiteCraftBridge.logoutMs(); } catch (e) {}
      accountApply(back); closeModal(); toast('ok', '已退出正版账号'); return;
    }
    api('/api/auth/logout', { method: 'POST', body: {} })
      .then(function () { S.config.account = back; accountApply(back); closeModal(); toast('ok', '已退出正版账号'); })
      .catch(function (e) { toast('error', '退出失败：' + e.message); });
  });
}
function renderShellBar() {
  if (!isShellMode()) return;
  const v = shellVersion();
  const t = document.getElementById('shell-ver-text');
  if (t) t.textContent = v || '选择版本';
  const d = document.getElementById('shell-dl-text');
  if (d) d.textContent = S.shellDownloading ? (S.dl.active ? S.dl.pct + '%' : '下载中…') : '下载';
}
/* 底部固定栏（启动条 + 底部导航）实测高度 → 写进 CSS 变量，
   内容区按真实遮挡高度留白，避免最后一行按钮被压在栏下点不到 */
function layoutBottomInset() {
  const cls = document.body.classList;
  if (!cls.contains('mode-shell') && !cls.contains('mode-phone')) return;
  const vh = window.innerHeight || document.documentElement.clientHeight || 0;
  if (!vh) return;
  let top = vh;
  const bars = [
    document.getElementById('shell-bar'),
    document.querySelector('.sidebar'),
    document.querySelector('.launchbar')
  ];
  for (let i = 0; i < bars.length; i++) {
    const el = bars[i];
    if (!el || el.hidden) continue;
    const cs = window.getComputedStyle(el);
    if (cs.display === 'none' || cs.position !== 'fixed') continue;
    const r = el.getBoundingClientRect();
    if (!r.height) continue;
    if (r.top < top) top = r.top;
  }
  const inset = Math.max(0, Math.round(vh - top));
  document.documentElement.style.setProperty('--lc-bottom-inset', inset + 'px');
}
/* 引擎回调入口（由原生侧 evaluateJavascript 调用） */
window.LC = {
  onEngine(evt, msg) {
    if (evt === 'versions') { syncInstalled(); renderShellBar(); return; }
    if (evt === 'progress') { handleEngineProgress(msg); return; }
    if (evt === 'progress-end') { onProgressEnded(msg); return; }
    if (evt === 'download-start') {
      S.shellDownloading = true; renderShellBar();
      if (!DL.isOn()) {
        DL.start({
          kind: 'version', title: '下载 ' + (shellVersion() || '游戏'),
          steps: ['确认版本文件清单', '下载游戏文件', '解压运行环境'], step: 0,
          meta: ['正在向服务器确认要下载哪些文件…']
        });
      }
      toast('info', '已开始下载，点右上角的 ✕ 可以收起进度');
      return;
    }
    if (evt === 'download-busy') { toast('info', '已经在下载了，等这次下完再点'); return; }
    if (evt === 'download-warn') { toast('warn', msg); return; }
    if (evt === 'download-ok') { dlSettle(true, '下载完成，可以启动了'); return; }
    if (evt === 'download-fail') { dlSettle(false, '下载失败：' + msg, shellVersion()); return; }
    if (evt === 'repair-ok') {
      let s = null;
      try { s = JSON.parse(msg || '{}'); } catch (e) {}
      DL.finish(true, '运行环境已就绪');
      toast('ok', envSummary(s));
      renderTools();
      return;
    }
    if (evt === 'repair-fail') {
      DL.finish(false, '运行环境修复失败');
      toast('error', msg);
      return;
    }
    if (evt === 'launch-fail') { toast('error', '启动失败：' + msg); return; }
    if (evt === 'login-progress') {
      // 引擎给的是步骤号 1~5（换 Live 令牌 → XBL → XSTS → MC 令牌 → 角色档案）
      const step = Number(msg) || 0;
      const tip = ['', '正在连接微软登录服务…', '正在换取 Xbox Live 凭据…',
        '正在验证 XSTS 授权…', '正在获取 Minecraft 令牌…', '正在读取游戏角色…'][step];
      const pct = step > 0 ? Math.min(96, Math.round(step / 6 * 100)) : 0;
      const fill = document.getElementById('ms-fill');
      if (fill) fill.style.width = pct + '%';
      setLoginMsg('login-msg-msa', tip || '正在验证微软账号…');
      return;
    }
    if (evt === 'login-ok') {
      let a = null;
      try { a = (typeof msg === 'string') ? JSON.parse(msg) : msg; } catch (e) {}
      if (!a || !a.name) { setLoginMsg('login-msg-msa', '登录返回的数据不完整', 'err'); return; }
      const acc = { type: 'msa', name: a.name, uuid: a.uuid || '', token: a.token || '' };
      accountApply(acc);
      const fill = document.getElementById('ms-fill');
      if (fill) fill.style.width = '100%';
      closeModal();
      toast('ok', '正版登录成功：' + acc.name);
      return;
    }
    if (evt === 'login-fail') {
      const fill = document.getElementById('ms-fill');
      if (fill) fill.style.width = '0';
      setLoginMsg('login-msg-msa', '登录失败：' + msg, 'err');
      toast('error', '正版登录失败：' + msg);
      return;
    }
  }
};

/* ---------------- 下载源：默认官方，慢的时候可手动切 BMCLAPI 加速 ---------------- */
function loadMirrorPref() {
  try { return localStorage.getItem('lc_mirror') === '1'; } catch (e) { return false; }
}
function applyMirror(on, silent) {
  S.mirror = !!on;
  try { localStorage.setItem('lc_mirror', S.mirror ? '1' : '0'); } catch (e) {}
  try {
    if (window.LiteCraftBridge && typeof window.LiteCraftBridge.setDownloadSource === 'function') {
      window.LiteCraftBridge.setDownloadSource(S.mirror);
    }
  } catch (e) {}
  renderSourceRow();
  if (!silent) toast('ok', S.mirror ? '已切到国内加速源（BMCLAPI）' : '已切到官方源，可能很慢');
}
function renderSourceRow() {
  const row = document.getElementById('src-row');
  if (!row) return;
  row.hidden = false;
  const btns = document.querySelectorAll('#src-row .src-btn');
  for (let i = 0; i < btns.length; i++) {
    btns[i].classList.toggle('active', (btns[i].getAttribute('data-src') === 'mirror') === !!S.mirror);
  }
  const hint = document.getElementById('src-hint');
  if (hint) hint.textContent = S.mirror ? '走 BMCLAPI 镜像，某些网络比官方快' : '官方源；如果一直很慢，切左边试试';
}

/* ---------------- 下载浮窗：显示到第几步，可收起并停靠屏幕右侧 ---------------- */
const DL = (function () {
  const KEY = 'lc_dlf_dock';
  let on = false, done = false, ok = true, docked = false;
  let kind = '', title = '', steps = [], step = 0, pct = 0, meta = [], cur = '';
  let cancelFn = null, retryFn = null, hideTimer = 0;

  function q(id) { return document.getElementById(id); }
  function isMobile() {
    const b = document.body.classList;
    return b.contains('mode-phone') || b.contains('mode-shell');
  }
  function dockPref() { try { return localStorage.getItem(KEY) === '1'; } catch (e) { return false; } }
  function saveDock(v) { try { localStorage.setItem(KEY, v ? '1' : '0'); } catch (e) {} }

  function paint() {
    const box = q('dlf'), dock = q('dlf-dock');
    if (!box || !dock) return;
    if (!on) {
      box.hidden = true; dock.hidden = true;
      document.body.classList.remove('dlf-open');
      return;
    }
    box.hidden = docked;
    dock.hidden = !docked;
    const p = Math.max(0, Math.min(100, Math.round(pct)));
    const ringP = done && ok ? 100 : p;
    const r1 = q('dlf-ring'), r2 = q('dlf-dock-ring');
    if (r1) r1.style.setProperty('--p', ringP);
    if (r2) r2.style.setProperty('--p', ringP);
    const mark = done ? (ok ? '✓' : '✕') : p + '%';
    if (q('dlf-pct')) q('dlf-pct').textContent = mark;
    if (q('dlf-dock-pct')) q('dlf-dock-pct').textContent = mark;

    const tEl = q('dlf-title');
    if (tEl) tEl.textContent = title;
    const sub = q('dlf-sub');
    if (sub) {
      sub.textContent = done
        ? (ok ? '已完成' : '已中断')
        : ('第 ' + Math.min(step + 1, steps.length) + ' 步 / 共 ' + steps.length + ' 步');
    }
    const ol = q('dlf-steps');
    if (ol) {
      ol.innerHTML = steps.map(function (name, i) {
        let cls = '';
        if (done) cls = ok ? 'done' : (i < step ? 'done' : (i === step ? 'fail' : ''));
        else cls = i < step ? 'done' : (i === step ? 'now' : '');
        const num = (i < step || (done && ok)) ? '✓'
          : (done && !ok && i === step ? '✕' : String(i + 1));
        return '<li class="' + cls + '"><i>' + num + '</i><span>' + esc(name) + '</span></li>';
      }).join('');
    }
    const fill = q('dlf-fill');
    if (fill) fill.style.width = (done && ok ? 100 : p) + '%';
    const m = q('dlf-meta');
    if (m) {
      m.innerHTML = (meta || []).filter(Boolean).map(function (x) { return '<span>' + esc(x) + '</span>'; }).join('');
    }
    const c = q('dlf-cur');
    if (c) { c.hidden = !cur; if (cur) c.textContent = '当前：' + cur; }
    const cancel = q('dlf-cancel');
    if (cancel) cancel.hidden = !cancelFn || done;
    const retryBtn = q('dlf-retry');
    if (retryBtn) retryBtn.hidden = !retryFn || !done || ok;
    const minBtn = q('dlf-min');
    if (minBtn) minBtn.hidden = done && ok;
    box.className = 'dlf' + (done ? (ok ? ' done-ok' : ' done-fail') : '');
    dock.className = 'dlf-dock' + (done ? (ok ? ' done-ok' : ' done-fail') : '');
    document.body.classList.toggle('dlf-open', !docked);
  }

  function start(cfg) {
    if (!isMobile()) return;
    cfg = cfg || {};
    on = true; done = false; ok = true;
    kind = cfg.kind || 'task';
    title = cfg.title || '下载中';
    steps = cfg.steps || ['准备', '下载文件', '保存'];
    step = Math.max(0, Math.min(cfg.step || 0, steps.length - 1));
    pct = cfg.pct || 0;
    meta = [].concat(cfg.meta || []);
    cur = cfg.cur || '';
    cancelFn = cfg.cancel || null;
    retryFn = cfg.retry || null;
    docked = dockPref();
    clearTimeout(hideTimer);
    paint();
  }
  function update(o) {
    if (!on) return;
    o = o || {};
    if (typeof o.pct === 'number' && isFinite(o.pct)) pct = Math.max(0, Math.min(100, o.pct));
    if (o.step !== undefined && o.step !== null) step = Math.max(step, Math.min(o.step, steps.length - 1));
    if (o.meta !== undefined) meta = [].concat(o.meta || []);
    if (o.cur !== undefined) cur = o.cur || '';
    if (o.title) title = o.title;
    paint();
  }
  function finish(good, msg, retry) {
    if (!on) return;
    ok = !!good; done = true;
    if (ok) { step = steps.length; pct = 100; }
    if (msg) title = msg;
    meta = [];
    cur = '';
    cancelFn = null;
    retryFn = (!ok && typeof retry === 'function') ? retry : null;
    paint();
    clearTimeout(hideTimer);
    hideTimer = setTimeout(function () { on = false; paint(); }, good ? 5000 : 9000);
  }
  function open() { if (!on) return; docked = false; saveDock(false); paint(); }
  function dock() { if (!on) return; docked = true; saveDock(true); paint(); }
  function close() { on = false; clearTimeout(hideTimer); paint(); }

  let bound = false;
  function initBind() {
    if (bound) return;
    bound = true;
    const bind = function (id, fn) {
      const el = q(id);
      if (el) el.addEventListener('click', fn);
    };
    bind('dlf-close', dock);
    bind('dlf-min', dock);
    bind('dlf-dock', open);
    bind('dlf-cancel', function () {
      if (typeof cancelFn === 'function') { try { cancelFn(); } catch (e) {} }
    });
    bind('dlf-retry', function () {
      const fn = retryFn;
      if (typeof fn !== 'function') return;
      close();
      try { fn(); } catch (e) { toast('error', '重试失败：' + e.message); }
    });
    paint();
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initBind);
  } else {
    setTimeout(initBind, 0);
  }

  return {
    start: start, update: update, finish: finish, open: open, dock: dock, close: close,
    isOn: function () { return on && !done; },
    kind: function () { return kind; }
  };
})();

/* ---------------- 下载 / 解压进度 ---------------- */
const DL_RES_FILES = 2131755368;  // newdl_downloading_game_files      %d/%d, %.2f MB/s
const DL_RES_SIZE = 2131755369;   // newdl_downloading_game_files_size %.2f/%.2f MB
const REC_LABEL = {
  download_minecraft: '正在下载游戏',
  extract_components: '正在准备运行环境',
  extract_single_files: '正在解压文件'
};
function fmtMB(v) {
  const n = Number(v);
  if (!isFinite(n)) return '';
  return n.toFixed(1) + ' MB';
}
function setDlProgress(o) {
  const done = !!o.done;
  const pct = Math.max(0, Math.min(100, Math.round(o.pct || 0)));
  S.dl.active = !done;
  S.dl.pct = pct;

  const bar = document.getElementById('shell-bar');
  const dl = document.getElementById('shell-dl');
  const txt = document.getElementById('shell-dl-text');
  if (bar) bar.classList.toggle('dling', !done);
  if (bar) bar.style.setProperty('--dl-p', pct + '%');
  if (dl) dl.classList.toggle('dling', !done);
  if (txt) txt.textContent = done ? (S.shellDownloading ? '下载中…' : '下载') : (o.chipText || ('下载 ' + pct + '%'));

  const card = document.getElementById('download-progress');
  if (!card) return;
  if (done) { card.hidden = true; return; }
  card.hidden = false;
  const put = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
  put('dp-phase', o.title || '下载中');
  put('dp-msg', o.meta || '');
  put('dp-count', pct + '%');
  put('dp-bytes', o.countText || '');
  put('dp-speed', o.speedText || '');
  put('dp-eta', o.etaText || '');
  put('dp-current', o.curText || '');
  const fill = document.getElementById('dp-fill');
  if (fill) fill.style.width = pct + '%';
}
function handleEngineProgress(raw) {
  let p = null;
  try { p = (typeof raw === 'string') ? JSON.parse(raw) : raw; } catch (e) { return; }
  if (!p || !p.rec) return;
  const pct = Number(p.pct) || 0;
  const isDl = p.rec === 'download_minecraft';
  // 引擎在后台自己跑（例如从桌面继续的下载），这里兜底开窗
  if (!DL.isOn()) {
    if (isDl) {
      DL.start({
        kind: 'version', title: '下载 ' + (shellVersion() || '游戏'),
        steps: ['确认版本文件清单', '下载游戏文件', '解压运行环境'], step: 1
      });
    } else {
      DL.start({
        kind: 'env', title: '准备运行环境',
        steps: ['检查运行环境', '解压内置 Java', '准备游戏文件'], step: 1
      });
    }
  }
  if (isDl) {
    const ver = shellVersion() || '';
    let countText = '';
    let etaText = '';
    if (Number(p.res) === DL_RES_FILES) countText = (p.a0 || 0) + ' / ' + (p.a1 || 0) + ' 个文件';
    else if (Number(p.res) === DL_RES_SIZE) {
      countText = fmtMB(p.a0) + ' / ' + fmtMB(p.a1);
      if (Number(p.a1) > 0 && Number(p.a2) > 0) {
        const rest = Math.max(0, (Number(p.a1) - Number(p.a0)) / Number(p.a2));
        etaText = rest > 60 ? '剩约 ' + Math.ceil(rest / 60) + ' 分钟' : '剩约 ' + Math.max(1, Math.ceil(rest)) + ' 秒';
      }
    }
    const speedText = (p.a2 === null || p.a2 === undefined) ? '' : (Math.round(Number(p.a2) * 10) / 10).toFixed(1) + ' MB/s';
    setDlProgress({
      pct: pct,
      title: '正在下载 ' + ver,
      meta: countText + (speedText ? ' · ' + speedText : '') + (etaText ? ' · ' + etaText : ''),
      countText: countText,
      speedText: speedText,
      etaText: etaText,
      chipText: pct + '%'
    });
    DL.update({ step: 1, pct: pct, title: '下载 ' + ver, meta: [countText, speedText, etaText] });
  } else {
    setDlProgress({
      pct: pct,
      title: (REC_LABEL[p.rec] || '处理中') + ' ' + pct + '%',
      meta: '首次在手机上启动要把内置 Java 解压出来，这一步没有网络也在跑，稍等一会就好',
      chipText: pct + '%'
    });
    DL.update({
      step: 1, pct: pct, title: REC_LABEL[p.rec] || '准备运行环境',
      meta: ['解压内置 Java 运行时', '这一步不联网，只在本机解压']
    });
  }
}
function onProgressEnded(rec) {
  if (rec === 'download_minecraft') {
    // 引擎收尾时无论成功失败都会把这条进度清掉，单看它判断不了结果，
    // 必须回查磁盘上版本 json 到底有没有写出来
    confirmDownload(0);
    return;
  }
  if (rec === 'extract_components' || rec === 'extract_single_files') {
    setDlProgress({ done: true });
    DL.finish(true, '运行环境准备好了');
    toast('ok', '运行环境准备好了');
  }
}
/* 原生桥：版本文件是否真的落地。桌面端没有这个桥，交给服务端判断 */
function bridgeHasVersion(v) {
  try {
    if (window.LiteCraftBridge && typeof window.LiteCraftBridge.hasVersion === 'function') {
      return !!window.LiteCraftBridge.hasVersion(v);
    }
  } catch (e) {}
  return true;
}
/* 统一收尾：底栏「下载中」和进度小窗必须同时结束，不能一个完成一个还在转 */
let dlLastSettle = { t: 0, ok: null };
function dlSettle(good, msg, failedVersion) {
  const now = Date.now();
  // 引擎的完成回调和进度清理会前后脚各报一次，别弹两遍提示
  const dup = (now - dlLastSettle.t < 3000) && dlLastSettle.ok === good;
  dlLastSettle = { t: now, ok: good };
  S.shellDownloading = false;
  setDlProgress({ done: true });
  renderShellBar();
  // 下载成功后版本文件刚落盘：把「已安装版本」列表同步出来，
  // 否则首页/版本页还停在 0 个版本，用户会以为没下成功
  if (good) {
    setTimeout(function () { syncInstalled(); }, 1000);
    setTimeout(function () { syncInstalled(); }, 3600);
    // 「点启动 → 发现没下载 → 自动下载」的情况：下完直接进游戏，省掉第二次点按
    const pending = S.pendingPlay;
    S.pendingPlay = null;
    if (pending) {
      setTimeout(function () {
        if (bridgeHasVersion(pending)) shellLaunch(pending);
        else toast('warn', pending + ' 还没下载完整，再点一次「启动」会继续补全');
      }, 1600);
    }
  }
  if (dup) return;
  if (good) {
    DL.finish(true, msg || '下载完成，可以启动了');
    toast('ok', msg || '下载完成，可以启动了');
  } else {
    // 引擎会跳过已落盘且校验通过的文件，重跑一次就是续传；不用从头再下
    const v = failedVersion || shellVersion();
    const retry = v ? function () { startVersionDownload(v); } : null;
    DL.finish(false, msg || '下载失败', retry);
    toast('error', (msg || '下载失败') + (retry ? ' · 可点小窗里的「重试下载」继续' : ''));
  }
}
function confirmDownload(tryNo) {
  const v = shellVersion();
  const n = tryNo || 0;
  if (!v) { dlSettle(false, '下载失败：没有选中版本'); return; }
  if (bridgeHasVersion(v)) { dlSettle(true, '下载完成，可以启动了'); return; }
  if (n >= 2) {
    dlSettle(false, '下载没有完成：' + v + ' 的版本文件没写出来。'
      + '如果反复这样，把下载源切成国内加速再试', v);
    return;
  }
  // 刚写完盘时文件系统可能有延迟，隔一会再确认一次
  setTimeout(function () { confirmDownload(n + 1); }, n === 0 ? 900 : 1800);
}
/* 开始下载某个版本：进度小窗 + 引擎后台任务 */
function startVersionDownload(v) {
  try { window.LiteCraftBridge.setDownloadSource(S.mirror); } catch (e) {}
  if (!v) { toast('warn', '请先选版本'); return; }
  if (S.shellDownloading || S.dl.active) { toast('info', '正在下载中，等这次下完再点'); return; }
  // 清掉上一次的报错，之后读到的才是这次产生的
  try { if (window.LiteCraftBridge.clearLastError) window.LiteCraftBridge.clearLastError(); } catch (e) {}
  try {
    DL.start({
      kind: 'version', title: '下载 ' + v,
      steps: ['确认版本文件清单', '下载游戏文件', '解压运行环境'], step: 0,
      meta: ['正在向服务器确认要下载哪些文件…']
    });
    window.LiteCraftBridge.download(v);
    S.shellDownloading = true; renderShellBar();
    toast('info', '开始下载 ' + v + '，右上角 ✕ 可以把进度收到右边');
  } catch (e) { toast('error', '下载失败：' + e.message); }
}
function initShellBar() {
  if (!isShellMode()) return;
  document.body.classList.add('mode-shell');
  const bar = document.getElementById('shell-bar');
  if (bar) bar.hidden = false;
  const ib = document.getElementById('install-banner');
  if (ib) ib.hidden = true;
  Array.prototype.forEach.call(document.querySelectorAll('p'), (p) => {
    if (p.textContent.indexOf('会帮你把下载') >= 0) {
      p.textContent = '在下面选一个版本，点「下载」拉取本体与依赖，再点「启动」直接进游戏。';
    }
  });
  const ver = document.getElementById('shell-ver');
  if (ver) ver.addEventListener('click', () => {
    syncInstalled(false);
    go('download');
    // 点底栏版本按钮就是「选择游戏」：有已下载版本直接切到「已安装」分类
    if (S.installed.length) {
      S.verType = 'installed'; S.verLimit = 60; S.verQuery = '';
      const se = document.getElementById('ver-search'); if (se) se.value = '';
      $$('.tab').forEach(t => t.classList.toggle('active', t.dataset.type === 'installed'));
      renderVersions();
    }
  });
  const dl = document.getElementById('shell-dl');
  if (dl) dl.addEventListener('click', () => {
    const v = shellVersion();
    if (!v) { toast('warn', '请先选版本'); return; }
    if (S.shellDownloading || S.dl.active) { toast('info', '正在下载中，等这次下完再点'); return; }
    startVersionDownload(v);
  });
  const play = document.getElementById('shell-play');
  if (play) play.addEventListener('click', () => {
    const v = shellVersion();
    if (!v) { toast('warn', '请先选版本'); return; }
    shellLaunch(v);
  });
  // 下载源（默认国内加速，可切官方）
  S.mirror = loadMirrorPref();
  const srcBtns = document.querySelectorAll('#src-row .src-btn');
  for (let i = 0; i < srcBtns.length; i++) {
    srcBtns[i].addEventListener('click', () => applyMirror(srcBtns[i].getAttribute('data-src') === 'mirror'));
  }
  applyMirror(S.mirror, true);

  // 手机壳模式：资源下载页只能「浏览 + 保存文件」（引擎没有加载器），先把话说清楚，
  // 免得用户加入整合包后找不到生成入口（那个浮窗在壳模式是隐藏的）。
  const addonGrid = document.getElementById('addon-grid');
  if (addonGrid && addonGrid.parentNode && !document.getElementById('shell-addon-note')) {
    const note = document.createElement('div');
    note.id = 'shell-addon-note';
    note.style.cssText = 'grid-column:1/-1;padding:11px 14px;font-size:12.5px;line-height:1.7;'
      + 'color:var(--muted);background:var(--card-2);border-radius:12px';
    note.innerHTML = '手机内置引擎目前<b>只能下载并启动原版版本</b>（没有 Fabric / Forge 加载器）。'
      + '这里可以浏览 Modrinth，并把模组 jar / 整合包<b>保存到手机</b>；想稳定玩模组请用电脑版。';
    addonGrid.parentNode.insertBefore(note, addonGrid);
  }

  renderShellBar();
  window.addEventListener('resize', layoutBottomInset);
  window.addEventListener('orientationchange', () => setTimeout(layoutBottomInset, 260));
  if (window.ResizeObserver) {
    const ro = new ResizeObserver(layoutBottomInset);
    if (bar) ro.observe(bar);
    const navBar = document.querySelector('.sidebar');
    if (navBar) ro.observe(navBar);
  }
  requestAnimationFrame(layoutBottomInset);
  setTimeout(layoutBottomInset, 320);
}
/* 引擎（游戏进程）出错时会把完整堆栈写到 files/lc_last_error.txt。
   以前读一次就清掉，用户回头想翻就没了；现在先存进本地历史再清文件：
   既不会每次回来都弹，设置里也随时能查到，不用再截图发我。 */
const DIAG_KEY = 'lc_diag_history';
function diagHistory() {
  try { const a = JSON.parse(localStorage.getItem(DIAG_KEY) || '[]'); return Array.isArray(a) ? a : []; }
  catch (e) { return []; }
}
function diagRemember(raw) {
  const h = diagHistory();
  if (h[0] === raw) return;
  h.unshift(raw);
  try { localStorage.setItem(DIAG_KEY, JSON.stringify(h.slice(0, 5))); } catch (e) {}
}
function diagFirstLine(raw) {
  return (String(raw).split('\n').filter(l => l.trim() && l.indexOf('时间：') !== 0)[0] || '').trim();
}
function engineDiagCheck() {
  if (!isShellMode() || !window.LiteCraftBridge || !window.LiteCraftBridge.lastError) return false;
  let raw = '';
  try { raw = String(window.LiteCraftBridge.lastError() || '').trim(); } catch (e) { return false; }
  if (!raw) return false;
  diagRemember(raw);
  renderTools();
  try { window.LiteCraftBridge.clearLastError(); } catch (e) {}
  if (S.diagShown === raw) return false;
  S.diagShown = raw;
  showEngineDiag(raw);
  return true;
}
function showEngineDiag(raw) {
  const first = (raw.split('\n').filter(l => l.trim() && l.indexOf('时间：') !== 0)[0] || '').trim();
  showModal(`<div class="modal-head"><h3>上次启动的报错</h3><button class="icon-btn" data-modal-close>✕</button></div>
    <div class="modal-body">
      <p><b>${esc(first.slice(0, 200))}</b></p>
      <p class="hint">这是引擎给出的完整堆栈。把下面这段发给我，就能直接定位到是哪一步出的问题。</p>
      <pre class="diag-pre" id="diag-pre">${esc(raw)}</pre>
    </div>
    <div class="modal-foot"><button class="btn ghost" id="diag-copy">复制全文</button><button class="btn primary" data-modal-close>知道了</button></div>`, true);
  const cp = document.getElementById('diag-copy');
  if (cp) cp.onclick = async () => {
    try { await copyText(raw); toast('ok', '已复制，粘贴发我即可'); } catch (e) { toast('warn', '复制失败，可以长按上面的文字手动选择'); }
  };
}

/* 运行环境自检：缺图形库 / 原生库是手机端「点启动没反应或闪退」最常见的原因 */
function envStatusGet() {
  try {
    const b = window.LiteCraftBridge;
    if (b && typeof b.envStatus === 'function') {
      const s = JSON.parse(String(b.envStatus() || '{}'));
      if (s && typeof s === 'object') return s;
    }
  } catch (e) {}
  return null;
}
function envSummary(s) {
  if (!s) return '读不到运行环境状态（当前不是手机安装包模式）。';
  if (s.lwjgl && s.natives) return '运行环境完整：LWJGL 图形库与原生库都在，可以直接启动。';
  const miss = [];
  if (!s.lwjgl) miss.push('LWJGL 图形库');
  if (!s.natives) miss.push('原生库 .so');
  return '运行环境缺少 ' + miss.join('、') + '，点「重新解压运行环境」修复（约 1~3 分钟）。';
}

/* 设置页「诊断与界面」：错误历史 + 热替换状态（仅手机壳模式可见） */
function renderTools() {
  const card = $('#card-tools');
  if (!card) return;
  const shell = isShellMode();
  card.style.display = shell ? '' : 'none';
  if (!shell) return;
  const h = diagHistory();
  const hint = $('#diag-hint');
  if (hint) hint.textContent = h.length
    ? `已记录 ${h.length} 条启动错误，最近一条：${diagFirstLine(h[0]).slice(0, 90)}`
    : '还没有记录到启动错误。';
  const envHint = $('#env-hint');
  if (envHint) {
    const es = envStatusGet();
    if (es) envHint.textContent = '当前：' + envSummary(es);
  }
  const badge = $('#tools-badge');
  if (badge) {
    badge.textContent = h.length ? '有报错记录' : '正常';
    badge.className = 'badge' + (h.length ? ' bad' : '');
  }
  let ov = '', dir = '';
  try {
    const b = window.LiteCraftBridge;
    if (b && b.uiOverrides) ov = String(b.uiOverrides() || '');
    if (b && b.uiDir) dir = String(b.uiDir() || '');
  } catch (e) {}
  S.uiDir = dir;
  const st = $('#hotui-state'), dl = $('#hotui-dir');
  if (st) st.textContent = ov ? '已启用外置界面：' + ov : '全部使用安装包内置界面';
  if (dl) dl.textContent = dir || '—';
}

/* 版本管理页上方的存储条：占用 / 可用空间 / 可清理缓存 */
function renderStorage() {
  const bar = $('#storage-bar');
  if (!bar) return;
  bar.hidden = false;
  let used = 0;
  for (const v of S.installed) used += Number(v.size) || 0;
  const cnt = $('#st-count'), u = $('#st-used'), f = $('#st-free'), c = $('#st-cache');
  if (cnt) cnt.textContent = S.installed.length + ' 个版本';
  if (u) u.textContent = '版本占用 ' + human(used);
  let got = false;
  if (S.mode === 'phone' && window.LiteCraftBridge && window.LiteCraftBridge.storageInfo) {
    try {
      const s = JSON.parse(window.LiteCraftBridge.storageInfo() || '{}');
      if (f) f.textContent = s.free ? human(s.free) : '—';
      if (c) c.textContent = s.cache ? human(s.cache) : '0 B';
      if (u && Number(s.versions)) u.textContent = '版本占用 ' + human(s.versions);
      got = true;
    } catch (e) {}
  }
  if (!got) {
    if (f) f.textContent = S.system.diskFree ? human(S.system.diskFree) : '—';
    if (c) c.textContent = '—';
  }
  const clear = $('#btn-clear-cache');
  if (clear) clear.style.display = (S.mode === 'phone' && got) ? '' : 'none';
}
function renderBuildFab() {
  const fab = document.getElementById('btn-build');
  if (!fab) return;
  const n = (S.build.mods || []).length;
  fab.hidden = false;
  const c = document.getElementById('build-count');
  if (c) c.textContent = n;
}
function renderAll() {
  renderStatus(); renderHome(); renderLaunchbar(); renderInstalled(); renderProgress();
  renderSettings(); renderMods(); renderJava(); renderAddonProgress(); renderPacks(); renderAddonFilters();
  renderStorage(); renderTools();
}
async function refreshJavaNeed() {
  const id = S.config.selectedVersion;
  if (!id) { S.javaNeed = null; return; }
  try { S.javaNeed = await api('/api/java/for-version?id=' + encodeURIComponent(id)); renderJava(); } catch (_) {}
}
async function loadVersions(refresh) {
  if (S.mode === 'phone') {
    try {
      $('#version-list').innerHTML = '<div class="loading">正在加载版本清单…</div>';
      const m = await PWA.mojangManifest(refresh);
      S.versions = m.versions.slice();
      S.latest = m.latest;
      syncInstalled();
      renderHome();
      if (refresh) toast('ok', `版本清单已刷新，共 ${S.versions.length} 个版本`);
    } catch (e) { $('#version-list').innerHTML = `<div class="loading">加载失败：${esc(e.message)}</div>`; toast('error', '版本清单加载失败：' + e.message); }
    return;
  }
  try {
    $('#version-list').innerHTML = '<div class="loading">正在加载版本清单…</div>';
    const r = await api('/api/versions' + (refresh ? '?refresh=1' : ''));
    S.versions = r.versions; S.latest = r.latest;
    renderVersions(); renderHome();
    if (refresh) toast('ok', `版本清单已刷新，共 ${r.versions.length} 个版本`);
  } catch (e) { $('#version-list').innerHTML = `<div class="loading">加载失败：${esc(e.message)}</div>`; toast('error', '版本清单加载失败：' + e.message); }
}
async function refreshInstalled() {
  if (S.mode === 'phone') { syncInstalled(); return; }
  try {
    const r = await api('/api/installed');
    S.installed = r.list;
    renderAll();
    const v = await api('/api/versions'); S.versions = v.versions; renderVersions();
  } catch (_) {}
}
async function loadMods() {
  const id = $('#mods-version').value || S.config.selectedVersion;
  if (!id) { S.mods = []; $('#mods-path').textContent = '扫描本地 mods 文件夹，启用 / 禁用 / 删除模组 jar'; renderMods(); renderHome(); return; }
  try { const r = await api('/api/mods?id=' + encodeURIComponent(id)); S.mods = r.list; $('#mods-path').textContent = r.dir; }
  catch (_) { S.mods = []; $('#mods-path').textContent = '扫描本地 mods 文件夹，启用 / 禁用 / 删除模组 jar'; }
  renderMods(); renderHome();
}

/* ---------------- 资源下载（Modrinth 模组 / 整合包） ---------------- */
const A = S.addon;
const fmtNum = n => Number(n) >= 10000 ? (Number(n) / 10000).toFixed(1) + ' 万' : String(Number(n) || 0);
const safeIcon = u => /^https:\/\//.test(String(u || '')) ? u : '';

function renderAddonFilters() {
  const mc = $('#addon-mcver');
  if (mc) {
    const cur = mc.value || 'all';
    const set = new Set(['all']);
    if (S.config.selectedVersion) set.add(S.config.selectedVersion);
    for (const v of S.installed) { set.add(v.pack ? v.pack.mcVersion : v.id); }
    for (const v of ['1.21.11', '1.21.8', '1.21.4', '1.21.1', '1.20.1', '1.19.2', '1.18.2', '1.16.5', '1.12.2']) set.add(v);
    mc.innerHTML = [...set].filter(Boolean).map(v => `<option value="${esc(v)}">${v === 'all' ? '全部 MC 版本' : esc(v)}</option>`).join('');
    if ([...set].includes(cur)) mc.value = cur;
  }
  const tv = $('#addon-target-version');
  if (tv) {
    const cur = tv.value || S.config.selectedVersion;
    tv.innerHTML = S.installed.length
      ? S.installed.map(v => `<option value="${esc(v.id)}">${esc(v.id)}${v.pack ? '（整合包）' : ''}</option>`).join('')
      : '<option value="">尚未安装版本</option>';
    if (cur && S.installed.some(v => v.id === cur)) tv.value = cur;
  }
  const desc = $('#addon-target-desc');
  if (desc) desc.textContent = S.installed.length
    ? '所选版本的 mods 文件夹（整合包会装进自己的独立实例）'
    : '请先在「下载游戏」安装一个版本';
  const box = $('#addon-target');
  if (box) box.hidden = A.kind !== 'mod';
}

function renderAddons() {
  const box = $('#addon-grid');
  if (!box) return;
  if (A.loading && !A.hits.length) { box.innerHTML = '<div class="loading">正在搜索 Modrinth…</div>'; $('#addon-more').hidden = true; return; }
  if (!A.hits.length) {
    box.innerHTML = `<div class="empty-state" style="grid-column:1/-1"><svg viewBox="0 0 24 24"><path d="M4 8h16v11H4zM4 8l2-4h12l2 4"/></svg><b>没有找到${A.kind === 'mod' ? '模组' : '整合包'}</b><span>换个关键词，或把 MC 版本 / 加载器筛选改成「全部」试试</span></div>`;
    $('#addon-more').hidden = true;
    return;
  }
  box.innerHTML = A.hits.map(h => {
    const icon = safeIcon(h.icon);
    const loaders = (h.loaders || []).slice(0, 2).map(l => `<span class="loader">${esc(l)}</span>`).join('');
    const cats = (h.categories || []).slice(0, 2).map(c => `<span>${esc(c)}</span>`).join('');
    const mcv = h.latestVersion ? `<span class="mc">${esc(h.latestVersion)}</span>` : '';
    return `<div class="addon-card" data-addon="${esc(h.slug || h.id)}">
      <div class="ac-icon ${A.kind === 'modpack' ? 'pack' : ''}">${esc((h.title || '?')[0].toUpperCase())}${icon ? `<img src="${esc(icon)}" alt="" loading="lazy" onerror="this.remove()">` : ''}</div>
      <div class="ac-body">
        <div class="ac-title"><span title="${esc(h.title)}">${esc(h.title)}</span><span class="ac-author">by ${esc(h.author || '—')}</span></div>
        <div class="ac-desc">${esc(h.description || '暂无简介')}</div>
        <div class="ac-tags">${loaders}${mcv}${cats}</div>
        <div class="ac-foot">
          <div class="ac-stat"><span>↓ ${fmtNum(h.downloads)}</span><span>★ ${fmtNum(h.follows)}</span></div>
          <button class="btn ghost small" data-addon="${esc(h.slug || h.id)}">查看版本 →</button>
        </div>
      </div>
    </div>`;
  }).join('');
  $('#addon-more').hidden = A.hits.length >= A.total || A.hits.length === 0;
  const btn = $('#btn-addon-more');
  if (btn) btn.textContent = `加载更多（已显示 ${A.hits.length} / ${fmtNum(A.total)}）`;
}

function renderAddonProgress() {
  const t = A.task || { status: 'idle' }, box = $('#addon-progress');
  if (!box) return;
  if (!t || t.status === 'idle') { box.hidden = true; return; }
  box.hidden = false;
  $('#ap-phase').textContent = t.phase || (t.status === 'done' ? '完成' : '处理中');
  $('#ap-msg').textContent = t.message || '';
  $('#ap-fill').style.width = (t.percent || 0) + '%';
  $('#ap-count').textContent = `${t.done || 0} / ${t.total || 0} 文件${t.failed ? ` · 失败 ${t.failed}` : ''}`;
  $('#ap-bytes').textContent = `${human(t.bytesDone || 0)} / ${human(t.bytesTotal || 0)}`;
  $('#ap-speed').textContent = human(t.speed || 0) + '/s';
  $('#ap-pct').textContent = (t.percent || 0) + '%';
  $('#ap-current').textContent = t.current || '—';
  $('#btn-addon-cancel').textContent = t.status === 'running' ? '取消下载' : '关闭进度';
}

function renderPacks() {
  const sec = $('#pack-section'), box = $('#pack-list');
  if (!sec || !box) return;
  const list = A.packs || [];
  sec.hidden = A.kind !== 'modpack' || !list.length;
  $('#pack-count').textContent = list.length;
  box.innerHTML = list.map(p => `<div class="pack-row">
    <div class="pk-ico">▣</div>
    <div class="pk-info"><b>${esc(p.projectTitle || p.id)} · ${esc(p.versionName || '')}</b>
      <div>MC ${esc(p.mcVersion || '—')} · ${esc(p.loader || '原版')} ${esc(p.loaderVersion || '')} · ${p.modCount || 0} 个模组 · ${fmtDate(p.installedAt)}</div></div>
    ${p.loaderReady === false ? `<span class="pk-warn" title="${esc(p.loaderNote || '')}">需手动装加载器</span>` : ''}
    <button class="btn ghost small" data-packsel="${esc(p.id)}">设为当前</button>
    <button class="btn ghost small" data-packopen="${esc(p.instanceDir || '')}">目录</button>
    <button class="btn ghost small" data-packdel="${esc(p.id)}" style="color:var(--red)">删除</button>
  </div>`).join('');
}

async function loadPacks() {
  try { const r = await api('/api/addon/packs'); A.packs = r.list; renderPacks(); } catch (_) {}
}

async function addonSearch(append = false) {
  if (S.mode === 'phone') return addonSearchPhone(append);
  if (A.loading) return;
  if (!append) { A.offset = 0; A.hits = []; }
  A.loading = true;
  renderAddons();
  const q = ($('#addon-search') && $('#addon-search').value || '').trim();
  const params = new URLSearchParams({
    q, type: A.kind, version: $('#addon-mcver').value || 'all',
    loader: $('#addon-loader').value || 'all', sort: $('#addon-sort').value || 'relevance',
    limit: 20, offset: A.offset
  });
  try {
    const r = await api('/api/addon/search?' + params);
    A.hits = append ? [...A.hits, ...r.hits] : r.hits;
    A.total = r.total; A.offset = r.offset + r.hits.length; A.loaded = true;
  } catch (e) {
    toast('error', '搜索失败：' + e.message);
    if (!A.hits.length) $('#addon-grid').innerHTML = `<div class="loading">搜索失败：${esc(e.message)}</div>`;
  }
  A.loading = false;
  renderAddons();
}

async function addonSearchPhone(append = false) {
  if (A.loading) return;
  if (!append) { A.offset = 0; A.hits = []; }
  A.loading = true;
  renderAddons();
  const q = ($('#addon-search') && $('#addon-search').value || '').trim();
  try {
    const r = await PWA.searchMods({
      query: q, type: A.kind, version: $('#addon-mcver').value || 'all',
      loader: $('#addon-loader').value || 'all', sort: $('#addon-sort').value || 'relevance',
      limit: 20, offset: A.offset
    });
    A.hits = append ? [...A.hits, ...r.hits] : r.hits;
    A.total = r.total; A.offset = r.offset + r.hits.length; A.loaded = true;
  } catch (e) {
    toast('error', '搜索失败：' + e.message);
    if (!A.hits.length) $('#addon-grid').innerHTML = `<div class="loading">搜索失败：${esc(e.message)}</div>`;
  }
  A.loading = false;
  renderAddons();
}

function switchAddonKind(kind) {
  A.kind = kind === 'modpack' ? 'modpack' : 'mod';
  $$('#addon-tabs .atab').forEach(b => b.classList.toggle('active', b.dataset.kind === A.kind));
  A.loaded = false; A.hits = []; A.offset = 0;
  renderAddonFilters(); renderPacks();
  addonSearch(false);
}

async function openAddonDetail(key) {
  const hit = A.hits.find(h => (h.slug || h.id) === key);
  if (!hit) return;
  if (S.mode === 'phone') return openAddonDetailPhone(hit);
  showModal('<div class="loading">正在加载资源详情…</div>', true);
  const id = hit.slug || hit.id;
  try {
    const vq = $('#addon-mcver').value === 'all' ? '' : $('#addon-mcver').value;
    const lq = $('#addon-loader').value === 'all' ? '' : $('#addon-loader').value;
    const vp = new URLSearchParams({ id });
    if (vq) vp.set('version', vq);
    if (lq) vp.set('loader', lq);
    const [pr, vr] = await Promise.all([
      api('/api/addon/project?id=' + encodeURIComponent(id)),
      api('/api/addon/versions?' + vp)
    ]);
    const p = pr.project, versions = (vr.list || []).slice(0, 40);
    A.detail = { hit, project: p, versions };
    const icon = safeIcon(p.icon || hit.icon);
    const isPack = A.kind === 'modpack';
    const rows = versions.length ? versions.map(v => {
      const ch = v.channel === 'release' ? '' : (v.channel === 'beta' ? 'beta' : 'alpha');
      const mc = (v.gameVersions || []).slice(-2).join(' / ') || '—';
      const ld = (v.loaders || []).slice(0, 2).join(' / ') || '—';
      return `<div class="av-row">
        <div class="av-info"><b title="${esc(v.name)}">${esc(v.name || v.number)}</b>
          <div><span>MC ${esc(mc)}</span><span>${esc(ld)}</span><span>${human(v.file.size || 0)}</span><span>${fmtDate(v.date)}</span></div></div>
        ${ch ? `<span class="av-tag ${ch}">${ch}</span>` : ''}
        <button class="btn primary small" data-adinstall="${esc(v.id)}">${isPack ? '安装整合包' : '下载模组'}</button>
      </div>`;
    }).join('') : '<div class="empty-mini">当前筛选条件下没有可用版本，试试把 MC 版本 / 加载器改成「全部」</div>';

    showModal(`<div class="modal-head"><h3>${isPack ? '安装整合包' : '下载模组'}</h3><button class="icon-btn" data-modal-close>✕</button></div>
      <div class="modal-body">
        <div class="ad-head">
          <div class="ac-icon ${isPack ? 'pack' : ''}">${esc((p.title || '?')[0].toUpperCase())}${icon ? `<img src="${esc(icon)}" alt="" onerror="this.remove()">` : ''}</div>
          <div><h3>${esc(p.title || hit.title)}</h3><p>${esc(p.description || hit.description || '暂无简介')}</p></div>
        </div>
        <div class="ad-meta"><span>by ${esc(p.author || hit.author || '—')}</span><span>↓ ${fmtNum(p.downloads || hit.downloads)}</span>
          <span>${(p.loaders || hit.loaders || []).slice(0, 4).map(esc).join(' · ') || '—'}</span>
          ${p.license ? `<span>${esc(p.license)}</span>` : ''}</div>
        <div class="ad-note">${isPack
          ? '<b>整合包会创建一个独立实例</b>：自动下载全部模组、配置覆盖文件与所需 Minecraft 本体；Fabric / Quilt 加载器自动装配成可启动版本。Forge / NeoForge 整合包的内容同样完整安装，但加载器需按实例目录里的说明用官方安装器补装。'
          : `<b>模组会下载到「${esc($('#addon-target-version').value || '当前版本')}」的 mods 文件夹</b>，并逐个校验 SHA1。勾选「安装必需依赖」时，会一并下载 Fabric API 等前置模组。安装前请确认已装好对应的 Forge / Fabric 加载器。`}</div>
        <div class="ad-versions">${rows}</div>
        ${isPack ? '' : `<div class="ad-opt"><label><input type="checkbox" id="ad-deps" checked> 同时安装必需依赖</label><span>共 ${vr.list.length} 个版本${vr.list.length > 40 ? '，显示前 40 个' : ''}</span></div>`}
      </div>
      <div class="modal-foot"><button class="btn ghost" data-modal-close>关闭</button></div>`, true);
  } catch (e) {
    closeModal(); toast('error', '详情加载失败：' + e.message);
  }
}

async function openAddonDetailPhone(hit) {
  showModal('<div class="loading">正在加载资源详情…</div>', true);
  const id = hit.slug || hit.id;
  try {
    const vq = $('#addon-mcver').value === 'all' ? '' : $('#addon-mcver').value;
    const lq = $('#addon-loader').value === 'all' ? '' : $('#addon-loader').value;
    const [pr, vr] = await Promise.all([
      PWA.modProject(id),
      PWA.modVersions(id, { version: vq, loader: lq })
    ]);
    const p = pr, versions = (vr || []).slice(0, 40);
    A.detail = { hit, project: p, versions };
    const icon = safeIcon(p.icon || hit.icon);
    const isPack = A.kind === 'modpack';
    const shell = isShellMode();
    const rows = versions.length ? versions.map(v => {
      const ch = v.channel === 'release' ? '' : (v.channel === 'beta' ? 'beta' : 'alpha');
      const mc = (v.gameVersions || []).slice(-2).join(' / ') || '—';
      const ld = (v.loaders || []).slice(0, 2).join(' / ') || '—';
      const label = isPack ? '下载 .mrpack' : (shell ? '下载到手机' : '加入整合包');
      return `<div class="av-row">
        <div class="av-info"><b title="${esc(v.name)}">${esc(v.name || v.number)}</b>
          <div><span>MC ${esc(mc)}</span><span>${esc(ld)}</span><span>${human(v.file.size || 0)}</span><span>${fmtDate(v.date)}</span></div></div>
        ${ch ? `<span class="av-tag ${ch}">${ch}</span>` : ''}
        <button class="btn primary small" data-adphone="${esc(v.id)}">${label}</button>
      </div>`;
    }).join('') : '<div class="empty-mini">当前筛选条件下没有可用版本，试试把 MC 版本 / 加载器改成「全部」</div>';

    showModal(`<div class="modal-head"><h3>${isPack ? '下载整合包' : (shell ? '下载模组文件' : '加入整合包')}</h3><button class="icon-btn" data-modal-close>✕</button></div>
      <div class="modal-body">
        <div class="ad-head">
          <div class="ac-icon ${isPack ? 'pack' : ''}">${esc((p.title || '?')[0].toUpperCase())}${icon ? `<img src="${esc(icon)}" alt="" onerror="this.remove()">` : ''}</div>
          <div><h3>${esc(p.title || hit.title)}</h3><p>${esc(p.description || hit.description || '暂无简介')}</p></div>
        </div>
        <div class="ad-meta"><span>by ${esc(p.author || hit.author || '—')}</span><span>↓ ${fmtNum(p.downloads || hit.downloads)}</span>
          <span>${(p.loaders || hit.loaders || []).slice(0, 4).map(esc).join(' · ') || '—'}</span></div>
        <div class="ad-note">${isPack
          ? (shell
            ? '<b>手机内置引擎暂不支持导入 .mrpack</b>：可以先把文件保存到手机，需要时用 <b>PojavLauncher</b> 打开；想直接玩整合包请在电脑版安装。'
            : '<b>这是 Modrinth 整合包</b>：点击版本右侧「下载 .mrpack」，把文件保存到手机后用 <b>PojavLauncher</b> 打开即可自动导入并运行（无需电脑）。')
          : (shell
            ? '<b>手机内置引擎目前只支持原版 Minecraft</b>（没有 Fabric / Forge 加载器）：这里只能把模组 jar 保存到手机，装上也不会被加载。想稳定玩模组请用电脑版。'
            : '<b>点击版本右侧「加入整合包」</b>，把模组加入右下方「我的整合包」。最后在「我的整合包」里生成 .mrpack，用 PojavLauncher 打开运行。')}</div>
        <div class="ad-versions">${rows}</div>
      </div>
      <div class="modal-foot"><button class="btn ghost" data-modal-close>关闭</button></div>`, true);
  } catch (e) {
    closeModal(); toast('error', '详情加载失败：' + e.message);
  }
}

async function addonInstall(versionId) {
  const d = A.detail;
  if (!d) return;
  const v = d.versions.find(x => x.id === versionId);
  if (!v) return;
  if (S.mode === 'phone') {
    const f = v.file || {};
    if (!f.url) { toast('error', '该版本没有可用的下载文件'); return; }
    if (A.kind === 'modpack') { downloadModpackMrpack(v); return; }
    if (isShellMode()) {
      // APK 的内置引擎目前只装原版：没有 Fabric/Forge 加载器，模组装了也加载不了。
      // 别再把用户加进一个看不见的整合包清单里 —— 直接把 jar 保存到手机。
      closeModal();
      saveRemoteFile({
        url: f.url, name: f.name || (((d.project.title || d.hit.title) || 'mod') + '.jar'),
        size: f.size, kind: 'mod',
        title: '下载模组 · ' + (d.project.title || d.hit.title),
        steps: ['连接 Modrinth', '下载模组文件', '保存到手机']
      }).then(function (ok) {
        if (ok) toast('info', '模组 jar 已保存到手机。手机内置引擎目前只支持原版，需要 Fabric/Forge 加载器才能加载模组；想稳定玩模组请用电脑版。');
      });
      return;
    }
    if (S.build.mods.some(m => m.versionId === versionId)) { toast('warn', '已在整合包中'); return; }
    S.build.mods.push({
      title: d.project.title || d.hit.title, versionId,
      file: { name: f.name || ((v.number || v.id) + '.jar'), url: f.url, sha1: f.sha1, size: f.size }
    });
    DL.start({
      kind: 'mod', title: '加入整合包 · ' + (d.project.title || d.hit.title),
      steps: ['读取版本信息', '写入整合包清单', '完成'],
      step: 1, pct: 65,
      meta: ['文件 ' + human(f.size || 0), '共 ' + S.build.mods.length + ' 个模组']
    });
    setTimeout(function () {
      DL.finish(true, '已加入整合包');
    }, 260);
    closeModal();
    renderBuildFab();
    toast('ok', `已加入整合包：${d.project.title || d.hit.title}（点击右下角「我的整合包」生成文件）`);
    return;
  }
  if (A.task.status === 'running') { toast('warn', '已有下载任务在进行中'); return; }
  try {
    if (A.kind === 'modpack') {
      await api('/api/addon/pack/install', {
        method: 'POST', body: {
          versionId, projectId: d.project.id, projectTitle: d.project.title, slug: d.hit.slug
        }
      });
      closeModal(); go('addons'); toast('ok', `开始安装 ${d.project.title}，进度见下方`);
    } else {
      const target = $('#addon-target-version').value || S.config.selectedVersion;
      if (!target) { toast('warn', '请先在「下载游戏」安装并选择一个版本'); closeModal(); go('download'); return; }
      const withDeps = $('#ad-deps') ? $('#ad-deps').checked : true;
      await api('/api/addon/mod/install', {
        method: 'POST', body: { versionId, name: d.project.title, targetVersion: target, withDeps }
      });
      closeModal(); go('addons'); toast('ok', `开始下载 ${d.project.title}`);
    }
  } catch (e) { toast('error', e.message); }
}

/* ---------------- 手机模式：把远程文件保存到手机 ----------------
   .mrpack 和模组 jar 都走这里：进度小窗 + 可取消 + 原生保存通道
   （APK 里 PWA.downloadBlob 被 MainActivity 换成按 base64 写进「下载」）。 */
async function saveRemoteFile(f) {
  const name = f.name || 'litecraft-file';
  const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
  DL.start({
    kind: f.kind || 'file', title: f.title || ('下载 ' + name),
    steps: f.steps || ['连接服务器', '下载文件', '保存到手机'],
    step: 0,
    cancel: ctrl ? function () { ctrl.abort(); } : null,
    meta: f.size ? ['文件大小 ' + human(f.size)] : []
  });
  try {
    DL.update({ step: 1, pct: 0, meta: ['正在建立连接…'], cur: name });
    const r = await fetch(f.url, {
      headers: { 'User-Agent': 'LiteCraft/1.0' },
      signal: ctrl ? ctrl.signal : undefined
    });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const total = Number(r.headers.get('content-length')) || Number(f.size) || 0;
    let blob;
    if (r.body && r.body.getReader) {
      const reader = r.body.getReader();
      const chunks = [];
      let got = 0, t0 = Date.now(), last = 0;
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        chunks.push(chunk.value);
        got += chunk.value.length;
        const now = Date.now();
        if (now - last > 200) {
          last = now;
          const sp = got / Math.max(0.25, (now - t0) / 1000);
          const rest = total > 0 ? (total - got) / Math.max(1, sp) : 0;
          DL.update({
            pct: total ? (got / total) * 100 : 0,
            meta: [
              human(got) + (total ? ' / ' + human(total) : ''),
              human(sp) + '/s',
              rest > 0 ? (rest > 60 ? '剩约 ' + Math.ceil(rest / 60) + ' 分钟' : '剩约 ' + Math.ceil(rest) + ' 秒') : ''
            ],
            cur: name
          });
        }
      }
      blob = new Blob(chunks, { type: 'application/octet-stream' });
    } else {
      blob = await r.blob();
    }
    DL.update({ step: 2, pct: 99, meta: ['共 ' + human(blob.size)], cur: name });
    PWA.downloadBlob(blob, name);
    DL.finish(true, '已保存到手机');
    toast('ok', '已保存到手机：' + name);
    return true;
  } catch (e) {
    const aborted = e && e.name === 'AbortError';
    DL.finish(false, aborted ? '已取消下载' : '下载失败');
    toast(aborted ? 'warn' : 'error', aborted ? '已取消下载' : '下载失败：' + e.message);
    return false;
  }
}

async function downloadModpackMrpack(v) {
  const f = v.file || {};
  if (!f.url) { toast('error', '该版本没有可用的 .mrpack 文件'); return; }
  const pname = (A.detail && A.detail.project && A.detail.project.title) || 'modpack';
  const fname = pname + '-' + (v.number || v.id) + '.mrpack';
  const ok = await saveRemoteFile({
    url: f.url, name: fname, size: f.size, kind: 'pack',
    title: '下载整合包 · ' + pname,
    steps: ['连接 Modrinth', '下载 .mrpack 文件', '保存到手机']
  });
  if (!ok) return;
  closeModal();
  toast('ok', '已下载 .mrpack，用 PojavLauncher 打开即可导入运行');
}

function selectBaseVersion(id) {
  // 用户改选了别的版本：之前「下载完自动启动」的意图就作废，别启到旧版本上
  if (S.pendingPlay && S.pendingPlay !== id) S.pendingPlay = null;
  S.build.mcVersion = id;
  S.config.selectedVersion = id;
  save({ selectedVersion: id });
  const done = (S.installed || []).some(v => v.id === id);
  toast('ok', done ? `已选 ${id}（已下载，点「启动」直接开玩）` : `已选 ${id}（点「下载」拉取，再点「启动」开玩）`);
  renderAll(); renderVersions(); renderBuildFab(); renderShellBar();
}

/* 每个版本独立的内存 / JVM 参数（电脑端；手机端内存由引擎自己管，不给这个入口） */
function openPerVersion(id) {
  const all = S.config.perVersion || {};
  const cur = all[id] || {};
  const on = !!all[id] && cur.enabled !== false;
  const mem = Number(cur.memory || S.config.memory || 4096);
  const jvm = cur.jvmArgs !== undefined ? cur.jvmArgs : (S.config.jvmArgs || '');
  showModal(`<div class="modal-head"><h3>${esc(id)} · 独立启动参数</h3><button class="icon-btn" data-modal-close>✕</button></div>
    <div class="modal-body">
      <label class="switch-row"><span><b>为这个版本单独设置</b><small>关掉就回到设置页的全局值</small></span><input type="checkbox" id="pv-enabled" ${on ? 'checked' : ''}><i></i></label>
      <label class="field" style="margin-top:12px"><span>最大内存：<b id="pv-mem-label">${mem} MB</b></span><input id="pv-memory" type="range" min="1024" max="16384" step="256" value="${mem}"></label>
      <label class="field"><span>附加 JVM 参数</span><input id="pv-args" type="text" value="${esc(jvm)}" placeholder="留空表示不使用附加参数"></label>
      <p class="hint">只影响 <b>${esc(id)}</b>：启动游戏、复制启动命令、导出独立脚本都会用这套参数。其它版本不受影响。</p>
    </div>
    <div class="modal-foot"><button class="btn ghost" id="pv-reset">恢复全局</button><button class="btn primary" id="pv-save">保存</button></div>`, true);
  const range = $('#pv-memory');
  if (range) range.oninput = () => { const l = $('#pv-mem-label'); if (l) l.textContent = range.value + ' MB'; };
  const btn = $('#pv-save');
  if (btn) btn.onclick = async () => {
    const next = Object.assign({}, all);
    next[id] = {
      enabled: $('#pv-enabled') ? $('#pv-enabled').checked : true,
      memory: Number(range ? range.value : mem),
      jvmArgs: $('#pv-args') ? $('#pv-args').value : ''
    };
    await save({ perVersion: next });
    closeModal();
    toast('ok', `${id} 的启动参数已保存`);
  };
  const reset = $('#pv-reset');
  if (reset) reset.onclick = async () => {
    const next = Object.assign({}, all);
    delete next[id];
    await save({ perVersion: next });
    closeModal();
    toast('ok', `已恢复 ${id} 使用全局设置`);
  };
}
function openBuildModal() {
  if (!S.build.mcVersion) {
    // 默认选一个最新正式版
    const rel = (S.versions || []).find(v => v.type === 'release');
    S.build.mcVersion = rel ? rel.id : (S.versions[0] && S.versions[0].id || '');
  }
  const mcOpts = (S.versions || []).slice(0, 80).map(v => `<option value="${esc(v.id)}" ${v.id === S.build.mcVersion ? 'selected' : ''}>${esc(v.id)}</option>`).join('');
  const loaderOpts = [
    ['', '原版（不装加载器）'],
    ['fabric-loader', 'Fabric'],
    ['quilt-loader', 'Quilt'],
    ['forge', 'Forge'],
    ['neoforge', 'NeoForge']
  ].map(([v, t]) => `<option value="${v}" ${v === S.build.loader ? 'selected' : ''}>${t}</option>`).join('');
  const modsHtml = (S.build.mods || []).length
    ? S.build.mods.map((m, i) => `<div class="build-mod"><span>${esc(m.title)}</span><button class="icon-btn" data-build-remove="${i}" title="移除">✕</button></div>`).join('')
    : '<div class="empty-mini">还没有加入模组，去「下载模组」挑几个吧</div>';
  showModal(`<div class="modal-head"><h3>我的整合包</h3><button class="icon-btn" data-modal-close>✕</button></div>
    <div class="modal-body">
      <p class="hint">这里生成的 .mrpack 文件，用手机上的 <b>PojavLauncher</b> 打开即可自动下载并运行（无需电脑）。</p>
      <label class="field"><span>基准版本（Minecraft）</span><select class="select" id="build-mc">${mcOpts}</select></label>
      <label class="field"><span>加载器</span><select class="select" id="build-loader">${loaderOpts}</select></label>
      <div class="build-mods-title">已加入模组（${S.build.mods.length}）</div>
      <div class="build-mods">${modsHtml}</div>
      <div class="ad-note">提示：Fabric / Quilt 模组需自行加入「Fabric API / Quilted Fabric API」等前置（可在 Modrinth 搜索后加入）。</div>
    </div>
    <div class="modal-foot">
      <button class="btn ghost" data-modal-close>关闭</button>
      <button class="btn primary" id="build-go">生成 .mrpack 并下载</button>
    </div>`, true);
  $('#build-mc').onchange = e => { S.build.mcVersion = e.target.value; };
  $('#build-loader').onchange = e => { S.build.loader = e.target.value; S.build.loaderVersion = ''; };
  $('#build-go').onclick = generateMrpack;
}

async function generateMrpack() {
  if (!S.build.mcVersion) { toast('warn', '请先选择基准版本'); return; }
  if (!(S.build.mods || []).length) { toast('warn', '请先加入至少一个模组'); return; }
  const sel = {
    name: 'LiteCraft 整合包 · ' + S.build.mcVersion,
    mcVersion: S.build.mcVersion,
    loader: S.build.loader || null,
    mods: S.build.mods
  };
  const btn = $('#build-go');
  if (btn) { btn.disabled = true; btn.textContent = '正在生成…'; }
  DL.start({
    kind: 'pack', title: '生成整合包 · MC ' + sel.mcVersion,
    steps: ['整理模组清单', '打包 .mrpack', '保存到手机'],
    step: 0, pct: 4,
    meta: [(sel.mods || []).length + ' 个模组' + (sel.loader ? ' · ' + sel.loader : ' · 原版')]
  });
  try {
    await new Promise(function (r) { setTimeout(r, 40); });
    DL.update({ step: 1, pct: 22, meta: ['正在获取加载器版本…'] });
    const bytes = await PWA.buildMrpack(sel);
    DL.update({ step: 2, pct: 88, meta: ['文件大小 ' + human(bytes.length || bytes.byteLength || 0)] });
    const fname = 'LiteCraft-' + S.build.mcVersion + (S.build.loader ? '-' + S.build.loader : '') + '.mrpack';
    PWA.downloadBlob(new Blob([bytes], { type: 'application/octet-stream' }), fname);
    DL.update({ step: 2, pct: 100, cur: fname });
    DL.finish(true, '整合包已保存到手机');
    closeModal();
    toast('ok', '已生成 .mrpack，用 PojavLauncher 打开即可运行');
  } catch (e) {
    DL.finish(false, '生成失败');
    toast('error', '生成失败：' + e.message);
    if (btn) { btn.disabled = false; btn.textContent = '生成 .mrpack 并下载'; }
  }
}

/* ---------------- 弹窗 ---------------- */
let modalAction = null;
function showModal(html, wide = false) {
  const m = $('#modal');
  m.className = 'modal' + (wide ? ' wide' : '');
  m.innerHTML = html;
  $('#modal-mask').classList.add('show');
}
function closeModal() { $('#modal-mask').classList.remove('show'); modalAction = null; }
function confirmModal(title, body, onOk, okText = '确定') {
  modalAction = onOk;
  showModal(`<div class="modal-head"><h3>${esc(title)}</h3></div><div class="modal-body">${body}</div>
    <div class="modal-foot"><button class="btn ghost" data-modal-close>取消</button><button class="btn primary" data-modal-ok>${esc(okText)}</button></div>`);
}
function guessJava(id) {
  const m = String(id).match(/^(\d+)\.(\d+)/);
  if (!m) return '以版本元数据为准';
  const major = +m[1], minor = +m[2];
  if (major === 1) {
    if (minor <= 16) return 'Java 8';
    if (minor === 17) return 'Java 16+';
    if (minor === 18 || minor === 19 || minor === 20) return 'Java 17+';
    return 'Java 21+';
  }
  return 'Java 21+（新版本可能更高）';
}
function installModal(id) {
  const v = S.versions.find(x => x.id === id) || {};
  const inst = S.installed.find(x => x.id === id);
  showModal(`<div class="modal-head"><h3>安装 Minecraft ${esc(id)}</h3><button class="icon-btn" data-modal-close>✕</button></div>
    <div class="modal-body">
      <div class="info-row"><span>版本类型</span><b>${esc(v.type || 'release')}</b></div>
      <div class="info-row"><span>发布时间</span><b>${fmtDate(v.releaseTime)}</b></div>
      <div class="info-row"><span>建议 Java</span><b>${guessJava(id)}</b></div>
      <div class="info-row"><span>当前状态</span><b>${inst ? '已安装（可补全缺失文件）' : '未安装'}</b></div>
      <label class="field"><span>下载源</span><select class="select" id="inst-source">
        <option value="official" ${S.config.downloadSource !== 'mirror' ? 'selected' : ''}>Mojang 官方源</option>
        <option value="mirror" ${S.config.downloadSource === 'mirror' ? 'selected' : ''}>BMCLAPI 国内镜像</option></select></label>
      <label class="switch-row"><span><b>下载资源文件</b><small>声音 / 材质 / 语言等，关闭可大幅加快安装</small></span><input type="checkbox" id="inst-assets" ${S.config.includeAssets !== false ? 'checked' : ''}><i></i></label>
      <p class="hint">文件会保存到 <b>${esc(S.config.gameDir)}</b>，逐个校验 SHA1，已完整的文件自动跳过。安装耗时取决于版本与网络。</p>
    </div>
    <div class="modal-foot"><button class="btn ghost" data-modal-close>取消</button><button class="btn primary" id="inst-go">开始下载</button></div>`);
  $('#inst-go').onclick = async () => {
    const source = $('#inst-source').value, includeAssets = $('#inst-assets').checked;
    closeModal(); go('download');
    try {
      await api('/api/download', { method: 'POST', body: { id, source, includeAssets } });
      toast('ok', `已开始下载 ${id}`);
    } catch (e) { toast('error', e.message); }
  };
}
function noJavaModal(id, major) {
  const m = major || 21;
  showModal(`<div class="modal-head"><h3>${esc(id)} 需要 Java ${m}</h3><button class="icon-btn" data-modal-close>✕</button></div>
    <div class="modal-body"><p>当前没有与这个游戏版本匹配的 Java 运行时，而「自动安装 Java」处于关闭状态。</p>
    <p>点击下方按钮，启动器会从镜像自动下载 <b>Eclipse Temurin JRE ${m}</b>（约 40~60 MB），解压到项目目录并自动配置，不需要手动安装、不写注册表。</p>
    <p class="hint">也可以在「设置 → Java 环境」里重新打开自动安装开关，之后所有版本都会按需自动补齐 Java。</p></div>
    <div class="modal-foot">
      <button class="btn ghost" id="mj-copy">复制命令</button>
      <button class="btn ghost" id="mj-settings">去设置</button>
      <button class="btn primary" id="mj-install">立即自动安装</button>
    </div>`);
  $('#mj-settings').onclick = () => { closeModal(); go('settings'); };
  $('#mj-copy').onclick = () => copyCmd(id);
  $('#mj-install').onclick = async () => {
    closeModal(); S.pendingLaunch = id; S.autoLaunchTries = 0;
    try { await api('/api/java/install', { method: 'POST', body: { major: m } }); toast('ok', `开始自动安装 Java ${m}，完成后自动启动`); }
    catch (e) { toast('error', e.message); }
  };
}
async function copyCmd(id) {
  try { const r = await api('/api/command?id=' + encodeURIComponent(id)); await copyText(r.command); toast('ok', '启动命令已复制'); }
  catch (e) { toast('error', e.message); }
}
async function exportScript(id) {
  try {
    const r = await api('/api/export-script', { method: 'POST', body: { id } });
    showModal(`<div class="modal-head"><h3>启动脚本已导出</h3><button class="icon-btn" data-modal-close>✕</button></div>
      <div class="modal-body"><p>已生成两个文件，保持在同一目录即可双击 <b>.bat</b> 独立启动游戏（需已安装 Java）：</p>
      <div class="info-row"><span>批处理</span><b>${esc(r.bat)}</b></div>
      <div class="info-row"><span>参数脚本</span><b>${esc(r.ps1)}</b></div>
      <p class="hint">${r.java ? '使用 Java：' + esc(r.java) : '尚未检测到 Java，脚本中使用 java 命令，请确保已加入 PATH。'}</p></div>
      <div class="modal-foot"><button class="btn ghost" id="ex-open">打开所在文件夹</button><button class="btn primary" data-modal-close>完成</button></div>`);
    $('#ex-open').onclick = () => api('/api/open', { method: 'POST', body: { path: r.bat.replace(/[^\\\/]+$/, '') } });
  } catch (e) { toast('error', e.message); }
}

/* ---------------- 日志抽屉 ---------------- */
function openDrawer(open) {
  $('#log-drawer').classList.toggle('show', open);
  $('#drawer-mask').classList.toggle('show', open);
  if (open) $('#log-body').scrollTop = $('#log-body').scrollHeight;
}
function appendLog(l) {
  S.logs.push(l);
  if (S.logs.length > 500) S.logs.shift();
  const box = $('#log-body');
  const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  const el = document.createElement('div');
  el.className = 'logline ' + (l.level || 'info');
  el.innerHTML = `<time>${fmtTime(l.time)}</time><span>${esc(l.text)}</span>`;
  box.appendChild(el);
  while (box.children.length > 500) box.removeChild(box.firstChild);
  $('#log-count').textContent = S.logs.length + ' 条';
  if (atBottom) box.scrollTop = box.scrollHeight;
  renderRecentLog();
}

/* ---------------- 动作 ---------------- */
async function doLaunch() {
  const id = S.config.selectedVersion || $('#launch-version').value;
  if (!id) { go('download'); toast('warn', '请先安装并选择一个版本'); return; }
  if (S.game.running) {
    try { await api('/api/stop', { method: 'POST' }); toast('ok', '已结束游戏进程'); } catch (e) { toast('error', e.message); }
    return;
  }
  if (S.javaState.status === 'running') {
    S.pendingLaunch = id;
    toast('ok', 'Java 正在自动安装，完成后会自动启动游戏');
    return;
  }
  try {
    const r = await api('/api/launch', { method: 'POST', body: { id } });
    if (r.needJava) {
      if (r.installing) { S.pendingLaunch = id; toast('ok', r.message || '正在自动安装所需 Java，完成后自动启动'); }
      else noJavaModal(id, r.major);
      return;
    }
    S.pendingLaunch = null; S.autoLaunchTries = 0;
    openDrawer(true);
    toast('ok', `${id} 正在启动…`);
  } catch (e) {
    toast('error', e.message);
    if (/缺少/.test(e.message)) { go('download'); toast('warn', '文件不完整，请在下载页重新点击该版本的「补全 / 重装」'); }
  }
}

/* ---------------- 事件绑定 ---------------- */
function bind() {
  const accBtn = $('#btn-account');
  if (accBtn) accBtn.addEventListener('click', openLoginModal);

  /* 诊断记录 / 界面热替换 / 存储清理 */
  const diagView = $('#btn-diag-view');
  if (diagView) diagView.onclick = () => {
    const h = diagHistory();
    if (!h.length) { toast('info', '还没有记录到启动错误'); return; }
    showEngineDiag(h[0]);
  };
  const diagCopy = $('#btn-diag-copy');
  if (diagCopy) diagCopy.onclick = async () => {
    const h = diagHistory();
    if (!h.length) { toast('info', '还没有记录到启动错误'); return; }
    try { await copyText(h.join('\n\n────────\n\n')); toast('ok', `已复制 ${h.length} 条错误记录`); }
    catch (e) { toast('warn', '复制失败'); }
  };
  const diagClear = $('#btn-diag-clear');
  if (diagClear) diagClear.onclick = () => {
    try { localStorage.removeItem(DIAG_KEY); } catch (e) {}
    try {
      const b = window.LiteCraftBridge;
      if (b && b.clearLastError) b.clearLastError();
    } catch (e) {}
    S.diagShown = null;
    renderTools();
    toast('ok', '错误记录已清除');
  };
  const hotuiCopy = $('#btn-hotui-copy');
  if (hotuiCopy) hotuiCopy.onclick = async () => {
    const d = S.uiDir || '';
    if (!d) { toast('info', '当前环境不支持界面热替换'); return; }
    try { await copyText(d); toast('ok', '目录路径已复制'); } catch (e) { toast('warn', '复制失败'); }
  };
  const envCheck = $('#btn-env-check');
  if (envCheck) envCheck.onclick = () => {
    const s = envStatusGet();
    const msg = envSummary(s);
    const h = $('#env-hint');
    if (h) h.textContent = '当前：' + msg;
    toast(s && s.lwjgl && s.natives ? 'ok' : 'warn', msg);
  };
  const envRepair = $('#btn-env-repair');
  if (envRepair) envRepair.onclick = () => {
    if (!isShellMode() || !window.LiteCraftBridge || !window.LiteCraftBridge.repairEnv) {
      toast('info', '只有手机安装包（APK）支持重新解压运行环境');
      return;
    }
    DL.start({
      kind: 'env', title: '重新解压运行环境',
      steps: ['检查存储空间', '解压内置组件', '补齐原生库'],
      step: 1, pct: 12,
      meta: ['首次解压约 1~3 分钟，期间请不要退出 App']
    });
    try { window.LiteCraftBridge.repairEnv(); }
    catch (e) { DL.finish(false, '无法调用原生修复'); toast('error', '修复失败：' + e.message); }
  };
  const stRefresh = $('#btn-storage-refresh');
  if (stRefresh) stRefresh.onclick = () => { renderStorage(); toast('ok', '已刷新存储占用'); };
  const cacheClear = $('#btn-clear-cache');
  if (cacheClear) cacheClear.onclick = () => {
    confirmModal('清理下载缓存',
      '<p>只删除缓存与崩溃报告目录，<b>不会动版本、存档、模组和资源文件</b>。</p><p class="hint">清理后下次启动可能需要重新校验部分文件。</p>',
      () => {
        let ok = false;
        try { ok = !!window.LiteCraftBridge.clearCache(); }
        catch (e) { toast('error', '清理失败：' + e.message); return; }
        toast(ok ? 'ok' : 'warn', ok ? '缓存已清理' : '部分文件没能删除，可稍后重试');
        renderStorage();
      }, '确认清理');
  };
  $('#nav').addEventListener('click', e => { const b = e.target.closest('.nav-item'); if (b) go(b.dataset.page); });
  document.addEventListener('click', e => {
    const g = e.target.closest('[data-go]'); if (g) go(g.dataset.go);
    const i = e.target.closest('[data-install]'); if (i) {
      if (S.mode === 'phone') {
        selectBaseVersion(i.dataset.install);
        // APK 内置引擎：选了就直接下，下完自动启动；网页版没有引擎，只选基准版本
        if (isShellMode()) startVersionDownload(i.dataset.install);
      } else installModal(i.dataset.install);
    }
    const pk = e.target.closest('[data-pick]'); if (pk) { selectBaseVersion(pk.dataset.pick); return; }
    const ps = e.target.closest('[data-playsh]'); if (ps) { selectBaseVersion(ps.dataset.playsh); shellLaunch(ps.dataset.playsh); return; }
    const sel = e.target.closest('[data-select]'); if (sel) {
      if (S.mode === 'phone') selectBaseVersion(sel.dataset.select);
      else { save({ selectedVersion: sel.dataset.select }); toast('ok', '已设为当前版本：' + sel.dataset.select); }
    }
    const la = e.target.closest('[data-launch]'); if (la) { save({ selectedVersion: la.dataset.launch }).then(doLaunch); }
    const ph = e.target.closest('[data-path]'); if (ph) {
      let root = '';
      try { root = window.LiteCraftBridge.gameDir() || ''; } catch (e) {}
      toast('info', '游戏目录：' + (root || 'Android/data/org.angelauramc.amethyst/files/.minecraft') + '/versions/');
      return;
    }
    const ov = e.target.closest('[data-openver]'); if (ov) api('/api/open', { method: 'POST', body: { target: 'version', id: ov.dataset.openver } });
    const pv = e.target.closest('[data-pv]'); if (pv) { openPerVersion(pv.dataset.pv); return; }
    const dl = e.target.closest('[data-del]'); if (dl) {
      const id = dl.dataset.del;
      confirmModal('删除版本 ' + id, `<p>将永久删除 <b>${esc(id)}</b> 的版本文件夹（含该版本隔离目录下的存档、模组与配置）。</p><p class="hint">此操作不可恢复。共享的 libraries / assets 不会被删除。</p>`, async () => {
        if (S.mode === 'phone') {
          let ok = false;
          try { ok = !!window.LiteCraftBridge.deleteVersion(id); } catch (e) { toast('error', '删除失败：' + e.message); return; }
          if (!ok) { toast('error', '删除失败，请检查文件权限'); return; }
          if (S.config.selectedVersion === id) {
            S.config.selectedVersion = ''; S.build.mcVersion = '';
            try { localStorage.setItem('lc_config', JSON.stringify(S.config)); } catch (e) {}
          }
          toast('ok', '版本已删除'); syncInstalled(); return;
        }
        try { await api('/api/version/delete', { method: 'POST', body: { id } }); toast('ok', '版本已删除'); await refreshInstalled(); } catch (e) { toast('error', e.message); }
      }, '确认删除');
    }
    if (e.target.closest('[data-modal-close]')) closeModal();
    const retryVers = e.target.closest('[data-retry-versions]');
    if (retryVers) { toast('info', '正在重新获取版本清单…'); loadVersions(true); return; }
    const ok = e.target.closest('[data-modal-ok]');
    if (ok && modalAction) { const fn = modalAction; closeModal(); fn(); }
  });
  $('#modal-mask').addEventListener('click', e => { if (e.target.id === 'modal-mask') closeModal(); });

  $$('.tab').forEach(t => t.onclick = () => { $$('.tab').forEach(x => x.classList.remove('active')); t.classList.add('active'); S.verType = t.dataset.type; S.verLimit = 60; renderVersions(); });
  $('#ver-search').addEventListener('input', e => { S.verQuery = e.target.value; S.verLimit = 60; renderVersions(); });
  $('#btn-more').onclick = () => { S.verLimit += 60; renderVersions(); };
  $('#btn-refresh-versions').onclick = () => loadVersions(true);
  $('#btn-cancel-download').onclick = async () => {
    if (S.task.status === 'running') { await api('/api/download/cancel', { method: 'POST' }); toast('warn', '正在取消…'); }
    else { S.task = { status: 'idle' }; renderProgress(); renderStatus(); }
  };

  $('#launch-version').onchange = e => save({ selectedVersion: e.target.value }).then(refreshJavaNeed);
  $('#btn-launch').onclick = doLaunch;
  $('#btn-copy-cmd').onclick = () => copyCmd(S.config.selectedVersion || $('#launch-version').value);
  $('#btn-export').onclick = () => exportScript(S.config.selectedVersion || $('#launch-version').value);

  $('#btn-log').onclick = () => openDrawer(true);
  $('#btn-log-2').onclick = () => openDrawer(true);
  $('#btn-close-log').onclick = () => openDrawer(false);
  $('#drawer-mask').onclick = () => openDrawer(false);
  $('#btn-clear-log').onclick = () => { S.logs = []; $('#log-body').innerHTML = ''; $('#log-count').textContent = '0 条'; renderRecentLog(); };
  $('#btn-copy-log').onclick = () => { copyText(S.logs.map(l => `[${l.time}] [${l.level}] ${l.text}`).join('\n')); toast('ok', '日志已复制'); };

  $('#btn-theme').onclick = () => { const t = S.config.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = t; save({ theme: t }); };
  $('.account').onclick = () => { openLoginModal(); };
  $('#btn-detect-java').onclick = async () => {
    if (S.mode === 'phone') { toast('info', '手机端已内置 Java 运行时，无需检测或安装'); return; }
    const r = await api('/api/java'); S.java = r; S.javaState = r.state || S.javaState; renderSettings(); renderJava(); renderStatus(); refreshJavaNeed(); toast(r.found ? 'ok' : 'warn', r.found ? '已找到 Java ' + r.version : '仍未检测到 Java'); };
  $('#btn-install-java').onclick = async () => {
    if (S.mode === 'phone') { toast('info', '手机端已内置 Java 运行时，无需检测或安装'); return; }
    const major = Number($('#java-major').value) || 21;
    try { await api('/api/java/install', { method: 'POST', body: { major, force: true } }); toast('ok', `开始安装 Java ${major}`); }
    catch (e) { toast('error', e.message); }
  };
  $('#btn-java-cancel').onclick = async () => { await api('/api/java/cancel', { method: 'POST' }); toast('warn', '正在取消安装…'); };
  const dirHint = (sub) => {
    let root = '';
    try { root = window.LiteCraftBridge.gameDir() || ''; } catch (e) {}
    toast('info', '手机目录：' + (root || 'Android/data/org.angelauramc.amethyst/files/.minecraft') + (sub || ''));
  };
  $('#btn-open-gamedir').onclick = () => S.mode === 'phone' ? dirHint('') : api('/api/open', { method: 'POST', body: { target: 'gameDir' } });
  $('#btn-open-gamedir-2').onclick = () => S.mode === 'phone' ? dirHint('') : api('/api/open', { method: 'POST', body: { target: 'gameDir' } });
  $('#btn-open-mods').onclick = () => S.mode === 'phone' ? dirHint('/mods') : api('/api/open', { method: 'POST', body: { target: 'mods', id: $('#mods-version').value } });
  $('#btn-refresh-mods').onclick = loadMods;
  $('#mods-version').onchange = loadMods;

  /* 资源下载 */
  $('#addon-tabs').addEventListener('click', e => {
    const b = e.target.closest('.atab');
    if (b && b.dataset.kind !== A.kind) switchAddonKind(b.dataset.kind);
  });
  $('#btn-addon-go').onclick = () => addonSearch(false);
  $('#btn-addon-refresh').onclick = () => { addonSearch(false); loadPacks(); };
  $('#btn-addon-more').onclick = () => addonSearch(true);
  $('#addon-search').addEventListener('keydown', e => { if (e.key === 'Enter') addonSearch(false); });
  const fab = document.getElementById('btn-build');
  if (fab) fab.onclick = openBuildModal;
  const pbClose = document.getElementById('btn-phone-banner-x');
  if (pbClose) pbClose.onclick = () => { const b = document.getElementById('phone-mode-banner'); if (b) b.hidden = true; };
  for (const id of ['#addon-mcver', '#addon-loader', '#addon-sort'])
    $(id).addEventListener('change', () => addonSearch(false));
  $('#btn-addon-cancel').onclick = async () => {
    if (A.task.status === 'running') { await api('/api/addon/cancel', { method: 'POST' }); toast('warn', '正在取消…'); }
    else { A.task = { status: 'idle' }; renderAddonProgress(); }
  };
  $('#btn-addon-openmods').onclick = () => S.mode === 'phone'
    ? dirHint('/mods')
    : api('/api/open', { method: 'POST', body: { target: 'mods', id: $('#addon-target-version').value } });
  $('#addon-grid').addEventListener('click', e => {
    const c = e.target.closest('[data-addon]');
    if (c) openAddonDetail(c.dataset.addon);
  });
  document.addEventListener('click', async e => {
    const inst = e.target.closest('[data-adinstall]');
    if (inst) { addonInstall(inst.dataset.adinstall); return; }
    const adp = e.target.closest('[data-adphone]');
    if (adp) { addonInstall(adp.dataset.adphone); return; }
    const brm = e.target.closest('[data-build-remove]');
    if (brm) {
      const idx = Number(brm.dataset.buildRemove);
      S.build.mods.splice(idx, 1); renderBuildFab();
      const box = document.querySelector('.build-mods'); if (box) openBuildModal();
      return;
    }
    const ps = e.target.closest('[data-packsel]');
    if (ps) { save({ selectedVersion: ps.dataset.packsel }); toast('ok', '已设为当前版本：' + ps.dataset.packsel); return; }
    const po = e.target.closest('[data-packopen]');
    if (po) {
      if (S.mode === 'phone') toast('info', '整合包目录：' + po.dataset.packopen);
      else api('/api/open', { method: 'POST', body: { path: po.dataset.packopen } });
      return;
    }
    const pd = e.target.closest('[data-packdel]');
    if (pd) {
      confirmModal('删除整合包', `<p>将永久删除 <b>${esc(pd.dataset.packdel)}</b> 的整个独立实例（含存档、模组与配置），此操作不可恢复。</p>`, async () => {
        try {
          await api('/api/addon/pack/delete', { method: 'POST', body: { id: pd.dataset.packdel } });
          toast('ok', '整合包已删除'); await loadPacks(); await refreshInstalled();
        } catch (err) { toast('error', err.message); }
      }, '确认删除');
    }
  });
  $('#mods-list').addEventListener('change', async e => {
    const t = e.target.closest('[data-modtoggle]'); if (!t) return;
    try { const r = await api('/api/mods/toggle', { method: 'POST', body: { id: $('#mods-version').value, file: t.dataset.modtoggle } }); S.mods = r.list; renderMods(); }
    catch (err) { toast('error', err.message); }
  });
  $('#mods-list').addEventListener('click', async e => {
    const d = e.target.closest('[data-moddel]'); if (!d) return;
    confirmModal('删除模组', `<p>确定删除 <b>${esc(d.dataset.moddel)}</b> 吗？此操作不可恢复。</p>`, async () => {
      try { const r = await api('/api/mods/delete', { method: 'POST', body: { id: $('#mods-version').value, file: d.dataset.moddel } }); S.mods = r.list; renderMods(); toast('ok', '已删除'); }
      catch (err) { toast('error', err.message); }
    }, '删除');
  });

  // 设置自动保存
  const map = {
    '#cfg-javaPath': 'javaPath', '#cfg-gameDir': 'gameDir',
    '#cfg-memory': 'memory', '#cfg-jvmArgs': 'jvmArgs', '#cfg-width': 'width', '#cfg-height': 'height',
    '#cfg-server': 'server', '#cfg-downloadSource': 'downloadSource', '#cfg-concurrency': 'concurrency',
    '#cfg-includeAssets': 'includeAssets', '#cfg-theme': 'theme', '#cfg-versionIsolation': 'versionIsolation',
    '#cfg-fullscreen': 'fullscreen', '#cfg-autoInstallJava': 'autoInstallJava'
  };
  let timer = null;
  let pendingPatch = {};
  // 多个输入框在 350ms 内连续修改时必须合并提交：
  // 以前每次都 clearTimeout 只留最后一个 patch，前一个字段会永远存不进去。
  const queueSave = patch => {
    Object.assign(pendingPatch, patch);
    clearTimeout(timer);
    timer = setTimeout(() => {
      const p = pendingPatch;
      pendingPatch = {};
      save(p);
    }, 350);
  };
  const nums = new Set(['memory', 'width', 'height', 'concurrency']);
  for (const [sel, key] of Object.entries(map)) {
    const el = $(sel);
    if (!el) continue;
    const evt = el.type === 'checkbox' || el.tagName === 'SELECT' || el.type === 'range' ? 'change' : 'change';
    el.addEventListener(evt, () => {
      let val = el.type === 'checkbox' ? el.checked : el.value;
      if (nums.has(key)) val = Number(val) || 0;
      if (key === 'theme') document.documentElement.dataset.theme = val;
      if (key === 'memory') $('#mem-label').textContent = val + ' MB';
      if (key === 'concurrency') $('#con-label').textContent = val;
      queueSave({ [key]: val });
      if (key === 'gameDir' || key === 'versionIsolation') setTimeout(refreshInstalled, 500);
      // 手机端没有电脑服务端的 /api/java，改这个输入框时不能去请求
      if (key === 'javaPath' && S.mode !== 'phone') setTimeout(async () => { S.java = await api('/api/java'); renderSettings(); renderStatus(); }, 500);
      if (key === 'downloadSource') renderStatus();
    });
    if (el.type === 'range') el.addEventListener('input', () => {
      if (key === 'memory') $('#mem-label').textContent = el.value + ' MB';
      if (key === 'concurrency') $('#con-label').textContent = el.value;
    });
  }
  setInterval(() => { $('#status-clock').textContent = new Date().toTimeString().slice(0, 8); }, 1000);
}

/* ---------------- SSE ---------------- */
function connectEvents() {
  const es = new EventSource('/api/events');
  es.addEventListener('progress', e => { S.task = JSON.parse(e.data); renderProgress(); renderStatus(); });
  es.addEventListener('log', e => appendLog(JSON.parse(e.data)));
  es.addEventListener('game', e => { S.game = JSON.parse(e.data); renderLaunchbar(); });
  es.addEventListener('toast', e => { const d = JSON.parse(e.data); toast(d.type, d.message); });
  es.addEventListener('java', async e => {
    const st = JSON.parse(e.data);
    S.javaState = st;
    renderJava(); renderStatus();
    if (st.status === 'done' || st.status === 'error' || st.status === 'cancelled') {
      try { S.java = await api('/api/java'); } catch (_) {}
      renderStatus(); renderSettings(); renderJava(); refreshJavaNeed();
      if (st.status === 'done' && S.pendingLaunch) {
        if (S.autoLaunchTries++ >= 3) { S.pendingLaunch = null; toast('warn', '自动启动重试次数过多，请手动点击启动'); return; }
        const id = S.pendingLaunch; S.pendingLaunch = null;
        toast('ok', `Java ${st.major} 已就绪，正在启动 ${id}…`);
        setTimeout(doLaunch, 900);
      }
    }
  });
  es.addEventListener('config', e => { S.config = JSON.parse(e.data); document.documentElement.dataset.theme = S.config.theme; renderSettings(); });
  es.addEventListener('installed', () => refreshInstalled());
  es.addEventListener('mods', () => loadMods());
  es.addEventListener('addon', async e => {
    const t = JSON.parse(e.data);
    A.task = t;
    renderAddonProgress(); renderStatus();
    const settled = ['done', 'error', 'cancelled'].includes(t.status);
    if (settled && A.lastStatus !== t.status) {
      A.lastStatus = t.status;
      await Promise.all([loadPacks(), refreshInstalled(), loadMods()]);
      const res = t.result || {};
      if (t.status === 'done' && res.kind === 'pack' && res.loaderReady && res.id) {
        save({ selectedVersion: res.id });
        toast('ok', '整合包已设为当前版本，点击「启动游戏」即可进入');
      }
      if (t.status === 'done' && res.loaderNote) toast('warn', res.loaderNote);
    }
    if (!settled) A.lastStatus = t.status;
  });
  es.onerror = () => { /* EventSource 自动重连 */ };
}

/* ---------------- PWA：可安装为手机 App（像网易版一样点图标全屏打开） ---------------- */
(function () {
  const banner = document.getElementById('install-banner');
  const btn = document.getElementById('btn-install');
  const xbtn = document.getElementById('btn-install-x');
  let deferred = null;

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    if (banner) banner.hidden = false;
  });

  function doInstall() {
    if (!deferred) {
      toast('info', '请在浏览器菜单中选择「添加到主屏幕」，即可像 App 一样使用');
      return;
    }
    deferred.prompt();
    deferred.userChoice.finally(() => { deferred = null; if (banner) banner.hidden = true; });
  }

  if (btn) btn.addEventListener('click', doInstall);
  if (xbtn) xbtn.addEventListener('click', () => { if (banner) banner.hidden = true; });
  window.addEventListener('appinstalled', () => { if (banner) banner.hidden = true; });

  // 移动端主动提示一次：引导用户「添加到主屏幕」
  if (window.matchMedia('(max-width: 760px)').matches) {
    setTimeout(() => { if (banner) banner.hidden = false; }, 1600);
  }
})();

bind();
bootstrap().catch(e => toast('error', '初始化失败：' + e.message));
