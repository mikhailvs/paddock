const K = 'lg13', F = ['./', 'index.html', 'geo.js', 'app.js', 'manifest.json', 'icon.svg'];
self.oninstall = e => e.waitUntil(caches.open(K).then(c => c.addAll(F)));
self.onactivate = e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== K).map(k => caches.delete(k)))));
// cache-first: field signal is flaky; refresh in background so the next launch gets updates
self.onfetch = e => e.respondWith(caches.match(e.request).then(hit => {
  const net = fetch(e.request).then(r => { if (r.ok) caches.open(K).then(c => c.put(e.request, r.clone())); return r; }).catch(() => hit);
  if (hit) e.waitUntil(net.catch(() => {})); // keep the SW alive so the refresh actually lands
  return hit || net;
}));
