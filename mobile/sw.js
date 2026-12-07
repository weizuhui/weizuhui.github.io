/* LiteCraft Service Worker — 仅缓存静态外壳，API 请求始终走网络，保证启动器实时数据不出错。 */
const CACHE = 'litecraft-v2-mobile';
const BASE = new URL('./', self.location).pathname; // 例如 /mobile/
const SHELL = [
  BASE, BASE + 'index.html', BASE + 'style.css', BASE + 'app.js', BASE + 'splash.js', BASE + 'splash.css',
  BASE + 'pwa-api.js', BASE + 'manifest.webmanifest', BASE + 'icon-192.png', BASE + 'icon-512.png',
  BASE + 'icon-maskable-512.png', BASE + 'apple-touch-icon.png'
];

self.addEventListener('install', (e) => { self.skipWaiting(); });

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;          // 跨域（下载/镜像）直接放行
  if (url.pathname.startsWith('/api/')) return;             // 接口永远走网络
  if (url.pathname.startsWith('/download')) return;

  e.respondWith((async () => {
    try {
      const net = await fetch(req);
      if (net.ok && (SHELL.includes(url.pathname) || url.pathname.startsWith(BASE + 'icon'))) {
        const cp = net.clone();
        const c = await caches.open(CACHE);
        c.put(req, cp);
      }
      return net;
    } catch (err) {
      const cached = await caches.match(req);
      if (cached) return cached;
      if (req.mode === 'navigate') return caches.match(BASE + 'index.html');
      return new Response('', { status: 504, statusText: 'offline' });
    }
  })());
});
