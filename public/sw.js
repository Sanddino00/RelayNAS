// Minimal network-only service worker for RelayNAS desktop app installability.
// Never caches /api/*, WebSocket streams, or decrypted user data.
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  // Always go straight to network so live encrypted chat & auth stay fresh
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request));
  }
});
