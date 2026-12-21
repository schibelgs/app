/* Financeiro · sw.js (11/12/2026) — deixa o sistema abrir no celular mesmo sem internet.
   Guarda só os ARQUIVOS DO PROGRAMA (html, css, js, imagens) deste mesmo endereço.
   Não guarda dados: eles ficam no banco do navegador (IndexedDB), que este arquivo não toca.
   Pedidos para a Microsoft (login e OneDrive) nunca passam pelo cache.
   Estratégia "rede primeiro": havendo internet, sempre usa a versão mais nova do programa. */
const CACHE = 'financeiro-programa-v1';
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', './index.html']).catch(() => {}))); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('financeiro-programa-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || /_dados|\/backups\//.test(u.pathname) || u.search.includes('code=')) return;
  e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then((k) => k.put(e.request, c)); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('./index.html'))));
});
