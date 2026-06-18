// sw.js — サービスワーカー（PWA用）
// 方針：ネットワーク優先（オンライン時は常に最新）＋オフライン時はキャッシュ退避。
const CACHE = 'kintai-v1';
const ASSETS = [
  './', './index.html', './css/styles.css', './manifest.json',
  './js/app.js', './js/store.js', './js/auth.js', './js/attendance.js',
  './js/config.js', './js/period.js', './js/calc.js', './js/ui-common.js',
  './js/ui-employee.js', './js/ui-admin.js', './js/export.js',
  './js/supabaseClient.js', './js/local-store.js', './js/cloud-store.js',
  './icons/icon-192.png', './icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).catch(() => {}));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  // 外部（Supabase / CDN）は介入せず素通し
  if (new URL(req.url).origin !== self.location.origin) return;
  // ネットワーク優先・失敗時キャッシュ
  e.respondWith(
    fetch(req)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        return res;
      })
      .catch(() => caches.match(req).then((r) => r || caches.match('./index.html')))
  );
});
