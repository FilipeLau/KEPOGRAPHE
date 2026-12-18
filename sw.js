// Ao alterar esta lista, troque a versão do cache.
const CACHE_NAME = 'esbocos-app-v3';

// Essenciais: se algum faltar, a instalação falha (o app precisa deles).
const LOCAL = [
  './',
  './index.html',
  './manifest.json'
];

// Opcionais: ícones. Se algum ainda não existir no repositório, não derruba a instalação.
const LOCAL_OPCIONAIS = [
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png'
];

const EXTERNOS = [
  'https://cdn.tailwindcss.com/',
  'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Lora:ital,wght@0,500;0,600;0,700;1,400&display=swap',
  'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css',
  'https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js',
  'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth-compat.js',
  'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore-compat.js'
];

// Só estes domínios entram no cache; login, Firestore, Drive e IA vão direto para a rede.
const HOSTS = [
  'cdn.tailwindcss.com',
  'fonts.googleapis.com',
  'fonts.gstatic.com',
  'cdnjs.cloudflare.com',
  'www.gstatic.com'
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(LOCAL);
    await Promise.allSettled(LOCAL_OPCIONAIS.map((url) => cache.add(url)));
    // Uma falha de CDN não impede a instalação.
    await Promise.allSettled(EXTERNOS.map(async (url) => {
      const req = new Request(url, { mode: 'no-cors' });
      await cache.put(req, await fetch(req));
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  const local = url.origin === self.location.origin;
  if (!local && !HOSTS.includes(url.hostname)) return;
  // www.gstatic.com também serve scripts do Google Login/Picker, que não devem ficar em cache:
  // dele só entra o SDK do Firebase.
  if (url.hostname === 'www.gstatic.com' && !url.pathname.startsWith('/firebasejs/')) return;
  // Caminhos reservados do Firebase (usados no login).
  if (local && url.pathname.startsWith('/__/')) return;

  e.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const salvar = async (res) => {
      if (res.ok || res.type === 'opaque') await cache.put(req, res.clone());
      return res;
    };

    // Arquivos do app: rede primeiro, para atualizações chegarem; cache se estiver offline.
    if (local) {
      try {
        return await salvar(await fetch(req));
      } catch (err) {
        const salvo = await cache.match(req, { ignoreSearch: true });
        if (salvo) return salvo;
        if (req.mode === 'navigate') return cache.match('./index.html');
        throw err;
      }
    }

    // Bibliotecas externas: cache primeiro.
    return (await cache.match(req)) || salvar(await fetch(req));
  })());
});
