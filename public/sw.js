const CACHE_NAME = 'nearus-shell-v15';
const PUSH_AUTH_CACHE = 'nearus-push-auth-v1';
const PUSH_AUTH_KEY = './__nearus_push_auth__';

const STATIC_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './icons/badge-96.png',
  './icons/icon.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME && key !== PUSH_AUTH_CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'SET_PUSH_AUTH' && data.payload) {
    event.waitUntil(
      caches.open(PUSH_AUTH_CACHE).then((cache) =>
        cache.put(
          PUSH_AUTH_KEY,
          new Response(JSON.stringify(data.payload), {
            headers: { 'Content-Type': 'application/json' },
          })
        )
      )
    );
  }

  if (data.type === 'CLEAR_PUSH_AUTH') {
    event.waitUntil(caches.open(PUSH_AUTH_CACHE).then((cache) => cache.delete(PUSH_AUTH_KEY)));
  }
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'NearUs',
    body: 'Neue Nachricht aus deinem Circle',
    tag: 'nearus-wave',
    actions: [
      { action: 'status:Unterwegs 🚶', title: '🚶 Unterwegs' },
      { action: 'status:Gleich da ⚡', title: '⚡ Gleich da' },
      { action: 'status:Zuhause 🏠', title: '🏠 Zuhause' },
    ],
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    } catch {
      payload.body = event.data.text() || payload.body;
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: './icons/icon-192.png',
      badge: './icons/badge-96.png',
      tag: payload.tag || 'nearus-wave',
      renotify: true,
      vibrate: [100, 50, 120],
      actions: Array.isArray(payload.actions) ? payload.actions : [],
      data: payload,
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  const notification = event.notification;
  const action = event.action || '';
  notification.close();

  // Android background Quick-Reply button — updates status without opening the app!
  if (action.startsWith('status:')) {
    const statusText = action.slice('status:'.length).trim();
    event.waitUntil(
      (async () => {
        try {
          const cache = await caches.open(PUSH_AUTH_CACHE);
          const res = await cache.match(PUSH_AUTH_KEY);
          if (!res) throw new Error('No push auth stored');
          const auth = await res.json();
          if (!auth.supabaseUrl || !auth.anonKey || !auth.deviceToken) {
            throw new Error('Incomplete push auth');
          }

          const rpcRes = await fetch(`${auth.supabaseUrl}/rest/v1/rpc/update_my_profile`, {
            method: 'POST',
            headers: {
              apikey: auth.anonKey,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              p_device_token: auth.deviceToken,
              p_status_note: statusText,
            }),
          });

          if (!rpcRes.ok) throw new Error(`HTTP ${rpcRes.status}`);

          await self.registration.showNotification('Status gesendet', {
            body: statusText,
            icon: './icons/icon-192.png',
            badge: './icons/badge-96.png',
            tag: 'nearus-status-confirm',
            silent: true,
          });
        } catch {
          await self.clients.openWindow(`./?quickreply=1`);
        }
      })()
    );
    return;
  }

  // Standard notification tap (iOS & Android)
  // Ping notifications immediately refresh & send fresh GPS; Waves open quick-reply
  event.waitUntil(
    (async () => {
      const isPing = notification.data && notification.data.type === 'ping';
      const query = isPing ? './?ping=1' : './?quickreply=1';
      const messageType = isPing ? 'HANDLE_PING' : 'OPEN_QUICK_REPLY';
      const targetUrl = new URL(query, self.registration.scope).href;
      const clientList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of clientList) {
        if ('focus' in client) {
          await client.focus();
          client.postMessage({ type: messageType, payload: notification.data });
          return;
        }
      }
      await self.clients.openWindow(targetUrl);
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never cache cross-origin APIs, Supabase, routing, geocoding, or map tiles
  if (url.origin !== self.location.origin) {
    return;
  }

  // Network-first for navigation so users always receive the latest build
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request, { cache: 'no-cache' })
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
          }
          return response;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  // Stale-while-revalidate for same-origin static assets
  event.respondWith(
    caches.match(request).then((cached) => {
      const fetchPromise = fetch(request)
        .then((response) => {
          if (response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);

      return cached || fetchPromise;
    })
  );
});
