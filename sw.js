// Service worker : l'appli s'ouvre même hors connexion.
// Pense à changer VERSION à chaque mise à jour pour forcer le rafraîchissement.
const VERSION = 'ostel-v12';
const META = 'ostel-meta'; // mémorise les rappels déjà envoyés
const FILES = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './paie.js',
  './firebase-config.js',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== META).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Seuls les fichiers de l'appli et la librairie Firebase passent par le cache.
// Les échanges avec Firestore et la connexion Google ne sont jamais interceptés.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  const sameOrigin = url.origin === self.location.origin;
  const firebaseLib = url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/');
  if (!sameOrigin && !firebaseLib) return;

  // no-cache : on revalide toujours auprès de GitHub, pour recevoir une mise à jour tout de suite
  e.respondWith(
    fetch(e.request, sameOrigin ? { cache: 'no-cache' } : undefined)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request).then((r) => r || (sameOrigin ? caches.match('./index.html') : Response.error())))
  );
});

/* ---------- Rappel du 1er du mois ----------
   Synchro périodique (Chrome Android, appli installée) : le navigateur réveille
   le service worker environ deux fois par jour ; on notifie une seule fois
   entre le 1er et le 5 du mois. */
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

async function rappelMensuel() {
  const d = new Date();
  if (d.getDate() > 5) return;
  const key = `/__rappel-${d.getFullYear()}-${d.getMonth() + 1}`;
  const meta = await caches.open(META);
  if (await meta.match(key)) return;
  const paie = MOIS[(d.getMonth() + 11) % 12];
  const de = /^[aeiou]/.test(paie) ? "d'" : 'de ';
  await self.registration.showNotification('Ostel · nouveau mois', {
    body: `Pensez à saisir vos paies ${de}${paie} pour le budget de ${MOIS[d.getMonth()]}.`,
    icon: 'icons/icon-192.png',
    badge: 'icons/icon-192.png',
    tag: 'ostel-rappel',
  });
  await meta.put(key, new Response('1'));
}

self.addEventListener('periodicsync', (e) => {
  if (e.tag === 'ostel-rappel') e.waitUntil(rappelMensuel());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) if ('focus' in c) return c.focus();
      return self.clients.openWindow('./');
    })
  );
});
