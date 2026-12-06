// Keeps the app shell so SnapWall opens quickly from the home screen. Only same-origin GETs are handled:
// API calls, photos and videos come from the API's origin and always go straight to the network, never a cache.
const CACHE = 'snapwall-shell-v1';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Photos and videos shared to SnapWall from another app (the manifest's share_target, Android only) arrive as a POST
// to ./share. They're kept in IndexedDB for the page, which then asks which event they're for. The database matches
// src/lib/shared.ts: change them together.
const SHARE_DB = 'snapwall-shared';
const SHARE_STORE = 'shared';

function keepShared(files) {
  return new Promise((resolve) => {
    const open = indexedDB.open(SHARE_DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(SHARE_STORE, { keyPath: 'id' });
    open.onerror = open.onblocked = () => resolve();
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction(SHARE_STORE, 'readwrite');
        // One share at a time: a newer one replaces any never added to an event.
        tx.objectStore(SHARE_STORE).put({ id: 'pending', files, at: Date.now() });
        tx.oncomplete = tx.onerror = tx.onabort = () => {
          db.close();
          resolve();
        };
      } catch {
        db.close();
        resolve();
      }
    };
  });
}

async function receiveShare(req) {
  try {
    const form = await req.formData();
    const files = form.getAll('media').filter((f) => f instanceof File && f.size > 0);
    if (files.length) await keepShared(files);
  } catch {
    // Nothing kept: the share page says nothing arrived.
  }
  return Response.redirect(new URL('./#/share', self.registration.scope).href, 303);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method === 'POST' && url.href.split(/[?#]/)[0] === new URL('./share', self.registration.scope).href) {
    event.respondWith(receiveShare(req));
    return;
  }
  if (req.method !== 'GET' || url.origin !== location.origin) return;

  if (req.mode === 'navigate') {
    // Network first, so a new deploy shows up on the next open; the cached page is only for when offline.
    // GitHub Pages lets browsers keep the page for 10 minutes, so it's checked with the server every time.
    event.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then((res) => {
          // Only the app itself is the shell; privacy.html is a separate page.
          if (res.ok && url.pathname.endsWith('/')) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put('./', copy));
          }
          return res;
        })
        .catch(() => caches.match('./').then((hit) => hit ?? Response.error())),
    );
  } else if (url.pathname.includes('/assets/')) {
    // Built assets have content hashes in their names, so a cached copy is never stale.
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ??
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
  }
});
