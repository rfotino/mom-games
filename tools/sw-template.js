const home = self.registration.scope;
const prefix = 'parlor:' + home + ':';
const release = '__RELEASE__';
const cacheName = prefix + release;
const entries = /*__INVENTORY__*/[];
const paths = new Set(entries.map(([name]) => new URL(name, home).href));
const chunks = new URL('assets/', home).href;
const clientsStore = 'parlor-clients:' + home;
const activeKey = new URL('.parlor/active', home).href;
const clientKey = id => new URL('.parlor/client/' + id, home).href;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const existed = await caches.has(cacheName);
    const cache = await caches.open(cacheName);
    try {
      for (const [name, expected] of entries) {
        const url = new URL(name, home).href;
        const response = await fetch(url, {
          cache: name.startsWith('assets/') ? 'default' : 'no-cache',
          credentials: 'same-origin'
        });
        if (!response.ok || response.redirected) throw Error('Missing ' + name);
        const bytes = await response.clone().arrayBuffer();
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
        const actual = Array.from(digest, n => n.toString(16).padStart(2, '0')).join('');
        if (actual !== expected) throw Error('Release mismatch for ' + name);
        await cache.put(url, response);
      }
    } catch (error) {
      if (!existed) await caches.delete(cacheName);
      throw error;
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const ledger = await caches.open(clientsStore);
    const old = (await caches.keys()).filter(key => key.startsWith(prefix) && key !== cacheName);
    const previous = await (await ledger.match(activeKey))?.text() ?? old.at(-1);
    const windows = (await self.clients.matchAll({type:'window', includeUncontrolled:true}))
      .filter(client => client.url.startsWith(home));
    const liveIds = new Set(windows.map(client => clientKey(client.id)));
    const keep = new Set();
    for (const window of windows) {
      const key = clientKey(window.id);
      const pinned = await (await ledger.match(key))?.text() ?? previous;
      if (old.includes(pinned)) {
        keep.add(pinned);
        await ledger.put(key, new Response(pinned));
      } else {
        await ledger.delete(key);
      }
    }
    for (const key of await ledger.keys()) {
      if (key.url !== activeKey && !liveIds.has(key.url)) await ledger.delete(key);
    }
    for (const key of old) if (!keep.has(key)) await caches.delete(key);
    await ledger.put(activeKey, new Response(cacheName));
    await self.clients.claim();
    for (const window of windows) window.postMessage({type:'PARLOR_RELEASE', release});
  })());
});

self.addEventListener('message', event => {
  if (event.data?.type !== 'PARLOR_PAGE' || !event.source?.id) return;
  event.waitUntil((async () => {
    const ledger = await caches.open(clientsStore);
    const key = clientKey(event.source.id);
    const version = event.data.release;
    if (version === release) await ledger.delete(key);
    else if (/^[a-f0-9]{20}$/.test(version) && await caches.has(prefix + version))
      await ledger.put(key, new Response(prefix + version));
    event.source.postMessage({type:'PARLOR_RELEASE', release});
  })());
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  url.search = '';
  url.hash = '';
  if (url.href === home) url.pathname += 'index.html';
  if (!paths.has(url.href) && !url.href.startsWith(chunks)) return;
  event.respondWith((async () => {
    if (event.clientId && event.request.mode !== 'navigate') {
      const ledger = await caches.open(clientsStore);
      const pinned = await (await ledger.match(clientKey(event.clientId)))?.text();
      if (pinned) {
        const old = await caches.match(url.href, {cacheName:pinned});
        if (old) return old;
      }
    }
    const cached = await caches.match(url.href, {cacheName});
    return cached || fetch(event.request);
  })());
});
