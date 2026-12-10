/* Service Worker — វត្តមាន 7B
 * ⚠️ រាល់ពេលកែឯកសារណាមួយ សូមប្ដូរលេខ VERSION ខាងក្រោម (ឧ. v1.0.1) ដើម្បីឱ្យទូរសព្ទទាញកំណែថ្មី
 */
const VERSION = 'v1.2.1';
const CACHE = 'att7b-' + VERSION;
const ASSETS = [
  './', './index.html', './app.css', './app.js', './config.js', './manifest.webmanifest',
  './icons/logo.webp', './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png',
  './icons/apple-touch-icon.png', './icons/favicon.png',
  './fonts/battambang-khmer-400-normal.woff2', './fonts/battambang-khmer-700-normal.woff2',
  './fonts/battambang-latin-400-normal.woff2', './fonts/battambang-latin-700-normal.woff2',
  './fonts/moul-khmer-400-normal.woff2'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('att7b-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;                       // API (POST) មិនឆ្លងកាត់ Cache
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;        // Google / Telegram មិនឆ្លងកាត់ Cache

  // ទំព័រ៖ សាកអ៊ីនធឺណិតមុន បើគ្មាន ប្រើពី Cache
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then(res => { const copy = res.clone(); caches.open(CACHE).then(c => c.put('./index.html', copy)); return res; })
        .catch(() => caches.match('./index.html', { ignoreSearch: true }))
    );
    return;
  }
  // ឯកសារផ្សេងៗ៖ ប្រើពី Cache (លឿន) ហើយធ្វើបច្ចុប្បន្នភាពនៅពីក្រោយ
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(hit => {
      const net = fetch(req).then(res => {
        if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
        return res;
      }).catch(() => hit);
      return hit || net;
    })
  );
});
