const CACHE = 'hale-eud77-helfer-v1';
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png'
];
self.addEventListener('install', e=>{
  e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)));
});
self.addEventListener('activate', e=>{
  e.waitUntil(self.clients.claim());
});
self.addEventListener('fetch', e=>{
  const url = new URL(e.request.url);
  if(ASSETS.includes(url.pathname.replace(/.*\//,'')) || ASSETS.includes('.'+url.pathname.replace(self.location.origin,''))){
    e.respondWith(caches.match(e.request).then(r=> r || fetch(e.request)));
    return;
  }
  // For cross-origin (like PDF links), just pass through
  e.respondWith(fetch(e.request).catch(()=> caches.match('./index.html')));
});
