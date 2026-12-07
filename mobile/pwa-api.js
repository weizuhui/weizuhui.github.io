'use strict';
/* LiteCraft · 手机独立模式客户端后端（零依赖、纯浏览器）
   用途：在不依赖电脑服务端的手机 / 静态托管环境下，直接通过浏览器拉取
        - Mojang 官方版本清单 / 版本 JSON（CORS 开放）
        - Modrinth 模组 / 整合包搜索与版本（CORS 开放）
        - Fabric / Quilt 加载器元数据（CORS 开放）
   最后把「选好的版本 + 模组」生成一个 .mrpack 整合包，交给手机上的 PojavLauncher
   原生下载本体并运行 —— 全程不需要电脑。
   本文件同时可在 Node 中 require 用于测试（返回 Uint8Array 而非 Blob）。 */
(function (root) {
  const BMCLAPI = 'https://bmclapi2.bangbang93.com';
  /* 版本清单多源：官方 + BMCLAPI 国内镜像 + 官方 v2 备份。
     国内直连 launchermeta 经常超时/被墙，只写死一个地址就等于「打开看不到版本」，
     所以按顺序尝试，全失败再退回本地缓存。 */
  const MOJANG_MANIFESTS = [
    'https://launchermeta.mojang.com/mc/game/version_manifest.json',
    BMCLAPI + '/mc/game/version_manifest.json',
    'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'
  ];
  const MOJANG_MANIFEST = MOJANG_MANIFESTS[0];
  const MODRINTH = 'https://api.modrinth.com/v2';
  const UA = 'LiteCraft/1.0 (local Minecraft launcher; https://modrinth.com)';
  const LOADERS = ['fabric', 'forge', 'neoforge', 'quilt', 'bukkit', 'spigot', 'paper'];
  const MANIFEST_CACHE_KEY = 'lc_manifest_v1';
  const MANIFEST_TTL = 12 * 3600 * 1000;

  /* ---------------- 网络 ---------------- */
  /* 老 WebView（Chrome < 103）没有 AbortSignal.timeout / AbortSignal.any，
     直接调用会抛 TypeError，导致版本清单、模组搜索全部失败 —— 手机端最常见的
     "打不开/加载失败"原因之一。这里手动用 AbortController + setTimeout 兜底。 */
  function timeoutSignal(ms) {
    if (typeof AbortController === 'undefined') return null;
    const ctl = new AbortController();
    const timer = setTimeout(() => { try { ctl.abort(); } catch (_) {} }, ms);
    return { signal: ctl.signal, done: () => clearTimeout(timer) };
  }
  async function jget(url, timeout = 25000) {
    const t = timeoutSignal(timeout);
    try {
      const r = await fetch(url, {
        signal: t ? t.signal : undefined,
        headers: { 'Accept': 'application/json', 'User-Agent': UA }
      });
      if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + url);
      return await r.json();
    } finally {
      if (t) t.done();
    }
  }

  /* ---------------- 模式探测 ---------------- */
  async function detectMode() {
    const t = timeoutSignal(2500);
    try {
      const loc = (typeof location !== 'undefined') ? location : { search: '' };
      const params = new URLSearchParams(loc.search || '');
      if (params.get('phone') || params.get('standalone')) return 'phone';
      // 能连上本机 /api 说明是桌面（电脑）启动器在提供服务 → 桌面模式
      const r = await fetch('/api/bootstrap', { signal: t ? t.signal : undefined });
      return r.ok ? 'desktop' : 'phone';
    } catch (_) { return 'phone'; }
    finally { if (t) t.done(); }
  }

  /* ---------------- Mojang 版本 ---------------- */
  let _manifest = null;
  function readManifestCache() {
    try {
      if (typeof localStorage === 'undefined') return null;
      const raw = localStorage.getItem(MANIFEST_CACHE_KEY);
      if (!raw) return null;
      const m = JSON.parse(raw);
      if (!m || !Array.isArray(m.versions) || !m.versions.length) return null;
      return m;
    } catch (_) { return null; }
  }
  function writeManifestCache(m) {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(MANIFEST_CACHE_KEY, JSON.stringify({
        at: Date.now(), source: m.source || '', latest: m.latest, versions: m.versions
      }));
    } catch (_) {}
  }
  function normalizeManifest(m) {
    return {
      latest: m.latest || {},
      versions: (m.versions || []).map(v => ({
        id: v.id, type: v.type, releaseTime: v.releaseTime, url: v.url, sha1: v.sha1
      }))
    };
  }
  async function mojangManifest(force) {
    if (_manifest && !force) return _manifest;
    const cached = readManifestCache();
    // 12 小时内的本地缓存直接用：手机弱网/断网时也能先看到版本列表
    if (!force && cached && Date.now() - Number(cached.at || 0) < MANIFEST_TTL) {
      _manifest = { latest: cached.latest, versions: cached.versions, source: cached.source || 'cache' };
      return _manifest;
    }
    let last;
    for (const url of MOJANG_MANIFESTS) {
      try {
        const data = await jget(url, 20000);
        if (!data || !Array.isArray(data.versions) || !data.versions.length) throw new Error('清单格式异常');
        _manifest = normalizeManifest(data);
        _manifest.source = url.indexOf('bmclapi') >= 0 ? 'bmclapi' : 'official';
        writeManifestCache(_manifest);
        return _manifest;
      } catch (e) { last = e; }
    }
    if (cached) {
      _manifest = { latest: cached.latest, versions: cached.versions, source: 'cache' };
      return _manifest;
    }
    throw last || new Error('无法获取版本清单（检查手机网络后点「重试」）');
  }
  async function versionJson(id) {
    const m = await mojangManifest();
    const v = m.versions.find(x => x.id === id);
    const urls = [];
    if (v && v.url) urls.push(v.url);
    urls.push(`${BMCLAPI}/version/${encodeURIComponent(id)}/json`);
    let last;
    for (const u of urls) {
      try { return await jget(u); } catch (e) { last = e; }
    }
    if (!v) throw new Error('未知版本 ' + id);
    throw last || new Error('无法获取版本 ' + id + ' 的元数据');
  }

  /* ---------------- Modrinth（复刻桌面 lib/modrinth.js） ---------------- */
  function normalizeHit(h) {
    return {
      id: h.project_id || h.id, slug: h.slug || '', type: h.project_type || 'mod',
      title: h.title || h.slug || '未命名', description: h.description || '',
      icon: h.icon_url || '', author: h.author || '',
      downloads: h.downloads || 0, follows: h.follows || 0,
      categories: (h.categories || []).filter(c => !LOADERS.includes(c)),
      loaders: (h.categories || []).filter(c => LOADERS.includes(c)).concat(h.loaders || []).filter((v, i, a) => a.indexOf(v) === i),
      versions: h.versions || [], latestVersion: (h.versions || []).slice(-1)[0] || '',
      updated: h.date_modified || '', created: h.date_created || '',
      color: h.color || null, featured: !!(h.featured || h.monetization_status)
    };
  }
  async function searchMods(opts = {}) {
    const type = opts.type === 'modpack' ? 'modpack' : 'mod';
    const facets = [['project_type:' + type]];
    if (opts.version && opts.version !== 'all') facets.push(['versions:' + opts.version]);
    if (opts.loader && opts.loader !== 'all') facets.push(['categories:' + opts.loader]);
    const params = new URLSearchParams({
      limit: String(Math.min(50, Math.max(1, Number(opts.limit) || 20))),
      offset: String(Math.max(0, Number(opts.offset) || 0)),
      index: opts.sort || (opts.query && opts.query.trim() ? 'relevance' : 'downloads')
    });
    const q = String(opts.query || '').trim();
    if (q) params.set('query', q);
    params.set('facets', JSON.stringify(facets));
    const data = await jget(`${MODRINTH}/search?${params}`, 25000);
    return { hits: (data.hits || []).map(normalizeHit), total: data.total_hits || 0, offset: data.offset || 0 };
  }
  async function modProject(idOrSlug) {
    if (!/^[A-Za-z0-9_\-]+$/.test(String(idOrSlug || ''))) throw new Error('项目 ID 不合法');
    const p = await jget(`${MODRINTH}/project/${encodeURIComponent(idOrSlug)}`, 25000);
    return {
      id: p.id, slug: p.slug, type: p.project_type, title: p.title, description: p.description,
      body: p.body || '', icon: p.icon_url || '', author: p.author || '',
      downloads: p.downloads || 0, follows: p.followers || 0, categories: p.categories || [],
      loaders: p.loaders || [], gameVersions: p.game_versions || [], versions: p.versions || [],
      license: (p.license && (p.license.name || p.license.id)) || ''
    };
  }
  function normalizeVersion(v) {
    const files = v.files || [];
    const primary = files.find(f => f.primary) || files[0] || {};
    return {
      id: v.id, projectId: v.project_id, name: v.name || v.version_number || '',
      number: v.version_number || '', changelog: v.changelog || '',
      gameVersions: v.game_versions || [], loaders: v.loaders || [],
      channel: v.version_type || 'release', date: v.date_published || '',
      downloads: v.downloads || 0,
      file: { name: primary.filename || '', url: primary.url || '', size: primary.size || 0, sha1: (primary.hashes || {}).sha1 || '', sha512: (primary.hashes || {}).sha512 || '' },
      files: files.map(f => ({ name: f.filename, url: f.url, size: f.size, primary: !!f.primary }))
    };
  }
  async function modVersions(idOrSlug, opts = {}) {
    if (!/^[A-Za-z0-9_\-]+$/.test(String(idOrSlug || ''))) throw new Error('项目 ID 不合法');
    const params = new URLSearchParams();
    if (opts.version && opts.version !== 'all') params.set('game_versions', JSON.stringify([opts.version]));
    if (opts.loader && opts.loader !== 'all') params.set('loaders', JSON.stringify([opts.loader]));
    const qs = params.toString();
    const arr = await jget(`${MODRINTH}/project/${encodeURIComponent(idOrSlug)}/version${qs ? '?' + qs : ''}`, 25000);
    if (!Array.isArray(arr)) throw new Error('版本列表格式异常');
    return arr.map(normalizeVersion);
  }
  async function modVersion(versionId) {
    if (!/^[A-Za-z0-9_\-]+$/.test(String(versionId || ''))) throw new Error('版本 ID 不合法');
    return normalizeVersion(await jget(`${MODRINTH}/version/${encodeURIComponent(versionId)}`, 20000));
  }

  /* ---------------- 加载器最新版 ---------------- */
  async function loaderVersion(loader, mc) {
    if (!loader || !mc) return null;
    try {
      if (loader === 'fabric-loader' || loader === 'fabric') {
        const list = await jget(`https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(mc)}`, 20000);
        const s = list.find(x => x && x.loader && x.loader.stable) || list[0];
        return s && s.loader ? s.loader.version : null;
      }
      if (loader === 'quilt-loader' || loader === 'quilt') {
        const list = await jget(`https://meta.quiltmc.org/v3/versions/loader/${encodeURIComponent(mc)}`, 20000);
        const s = list.find(x => x && x.loader) || list[0];
        return s && s.loader ? s.loader.version : null;
      }
    } catch (_) {}
    return null;
  }

  /* ---------------- ZIP（store 无压缩，纯 JS） ---------------- */
  function crc32(buf) {
    let table = crc32._t;
    if (!table) {
      table = crc32._t = [];
      for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); table[n] = c >>> 0; }
    }
    let crc = 0xFFFFFFFF;
    for (let i = 0; i < buf.length; i++) crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 0xFF];
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }
  function zipStore(entries) {
    const enc = new TextEncoder();
    const chunks = [];
    const central = [];
    let offset = 0;
    for (const e of entries) {
      const nameBytes = enc.encode(e.name);
      const data = e.data;
      const crc = crc32(data);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true);
      lh.setUint16(4, 20, true); lh.setUint16(6, 0, true); lh.setUint16(8, 0, true);
      lh.setUint16(10, 0, true); lh.setUint16(12, 0, true);
      lh.setUint32(14, crc, true);
      lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true);
      lh.setUint16(26, nameBytes.length, true); lh.setUint16(28, 0, true);
      const lhB = new Uint8Array(lh.buffer);
      chunks.push(lhB, nameBytes, data);

      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true);
      ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0, true);
      ch.setUint16(10, 0, true); ch.setUint16(12, 0, true); ch.setUint16(14, 0, true);
      ch.setUint32(16, crc, true);
      ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true);
      ch.setUint16(28, nameBytes.length, true); ch.setUint16(30, 0, true);
      ch.setUint16(32, 0, true); ch.setUint16(34, 0, true); ch.setUint16(36, 0, true);
      ch.setUint32(38, 0, true); ch.setUint32(42, offset, true);
      const chB = new Uint8Array(ch.buffer);
      central.push(chB, nameBytes);
      offset += lhB.length + nameBytes.length + data.length;
    }
    const centralSize = central.reduce((s, c) => s + c.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(4, 0, true); end.setUint16(6, 0, true);
    end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
    end.setUint32(12, centralSize, true); end.setUint32(16, centralOffset(), true);
    end.setUint16(20, 0, true);
    function centralOffset() { return offset; }
    const out = new Uint8Array(offset + centralSize + 22);
    let p = 0;
    for (const c of chunks) { out.set(c, p); p += c.length; }
    for (const c of central) { out.set(c, p); p += c.length; }
    out.set(new Uint8Array(end.buffer), p);
    return out;
  }

  /* ---------------- 生成 .mrpack ---------------- */
  async function buildMrpackIndex(sel) {
    const files = [];
    for (const mod of (sel.mods || [])) {
      const f = mod.file || {};
      if (!f.url) continue;
      files.push({
        path: 'mods/' + (f.name || ((mod.title || 'mod') + '.jar')),
        downloads: [f.url],
        hashes: f.sha1 ? { sha1: f.sha1 } : {},
        fileSize: f.size || 0,
        env: { client: 'required', server: 'unsupported' }
      });
    }
    const deps = { minecraft: sel.mcVersion };
    if (sel.loader && sel.loaderVersion) deps[sel.loader] = sel.loaderVersion;
    else if (sel.loader) {
      const lv = await loaderVersion(sel.loader, sel.mcVersion);
      if (lv) deps[sel.loader] = lv;
    }
    return {
      formatVersion: 1, game: 'minecraft',
      versionId: 'litecraft-' + Date.now(),
      name: sel.name || 'LiteCraft 整合包',
      summary: sel.summary || ('由 LiteCraft 生成 · MC ' + sel.mcVersion + (sel.loader ? ' · ' + sel.loader : '')),
      dependencies: deps, files
    };
  }
  /** 返回 Uint8Array（Node 可直接写盘；浏览器再包 Blob 下载） */
  async function buildMrpack(sel) {
    const index = await buildMrpackIndex(sel);
    const enc = new TextEncoder();
    const entries = [{ name: 'modrinth.index.json', data: enc.encode(JSON.stringify(index, null, 2)) }];
    const readme = enc.encode(
      '# ' + index.name + '\n\n本整合包由 LiteCraft 生成。\n' +
      '导出方式：在手机上用 PojavLauncher 打开此 .mrpack 文件，即可自动下载所需文件并运行（无需电脑）。\n' +
      'MC ' + sel.mcVersion + (sel.loader ? ' · 加载器 ' + sel.loader : '') + ' · 含 ' + (sel.mods || []).length + ' 个模组。\n'
    );
    entries.push({ name: 'overrides/README.txt', data: readme });
    return zipStore(entries);
  }
  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }
  async function downloadMrpack(sel, filename) {
    const bytes = await buildMrpack(sel);
    downloadBlob(new Blob([bytes], { type: 'application/octet-stream' }), filename || ((sel.name || 'litecraft') + '.mrpack'));
  }

  const API = {
    MOJANG_MANIFEST, MOJANG_MANIFESTS, BMCLAPI, MODRINTH,
    detectMode, mojangManifest, versionJson,
    searchMods, modProject, modVersions, modVersion,
    loaderVersion, crc32, zipStore, buildMrpackIndex, buildMrpack, downloadBlob, downloadMrpack
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.PWA = API;
})(typeof window !== 'undefined' ? window : globalThis);
