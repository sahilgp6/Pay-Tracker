// Pay Tracker lab: offline service worker, scoped to /lab/ only (the live app keeps its own).
// Network first for the app's files, so a new build arrives as soon as you are online; the saved copy is used when
// there is no signal, so the lab and its briefing map open in the air. Map tiles are saved separately by the map
// itself. Your data is never cached here: it lives in the browser's local storage on your device.

const BUILD = 147;                                    // set by tools/lab-offline.py from lab.js, so every build installs afresh
const CACHE = 'pay-tracker-lab-v7-b' + BUILD;
const SCOPE = self.registration.scope;               // .../lab/
const ROOT = new URL('../', SCOPE).href;              // .../ (for the shared PDF reader)
const PRECACHE = [
  '',
  'brief.js',
  'briefparse.js',
  'cameras.json',
  'field.js',
  'gazetteer.json',
  'globedata.js',
  'hw.js',
  'index.html',
  'intro.js',
  'jet737.js',
  'lab.css',
  'lab.js',
  'manifest.json',
  'mapdata.js',
  'motion.js',
  'osint.css',
  'osint.js',
  'osintdata.json',
  'rwydata.js',
  'tzdata.js',
  'world3d.js',
  'delay/fade.js',
  'delay/index.html',
  'delay/assets/bagtrain_top.png',
  'delay/assets/cargo_top.png',
  'delay/assets/city_top.png',
  'delay/assets/final_top.png',
  'delay/assets/fod_top.png',
  'delay/assets/heli_back.png',
  'delay/assets/heli_cockpit.png',
  'delay/assets/heli_enemy.png',
  'delay/assets/heli_top.png',
  'delay/assets/ironvale.glb',
  'delay/assets/jet_back.png',
  'delay/assets/jet_cockpit.png',
  'delay/assets/jet_enemy.png',
  'delay/assets/jet_top.png',
  'delay/assets/nova_top.png',
  'delay/assets/patience_top.png',
  'delay/assets/perimeter_top.png',
  'delay/assets/pool_top.png',
  'delay/assets/realm_top.png',
  'delay/assets/ship_back.png',
  'delay/assets/ship_cockpit.png',
  'delay/assets/ship_enemy.png',
  'delay/assets/ship_top.png',
  'delay/assets/sub_back.png',
  'delay/assets/sub_cockpit.png',
  'delay/assets/sub_enemy.png',
  'delay/assets/sub_top.png',
  'delay/assets/sweep_top.png',
  'delay/assets/tank_back.png',
  'delay/assets/tank_cockpit.png',
  'delay/assets/tank_enemy.png',
  'delay/assets/tank_top.png',
  'delay/engine/arcade.js',
  'delay/engine/engine.js',
  'delay/engine/iso.js',
  'delay/engine/pw.css',
  'delay/fonts/silkscreen-400.woff2',
  'delay/fonts/silkscreen-700.woff2',
  'delay/fonts/silkscreen.css',
  'delay/games/bagtrain.html',
  'delay/games/cargo.html',
  'delay/games/city.html',
  'delay/games/final.html',
  'delay/games/fod.html',
  'delay/games/heli.html',
  'delay/games/jet.html',
  'delay/games/nova.html',
  'delay/games/patience.html',
  'delay/games/perimeter.html',
  'delay/games/pool.html',
  'delay/games/realm.html',
  'delay/games/ship.html',
  'delay/games/sub.html',
  'delay/games/sweep.html',
  'delay/games/tank.html',
  'fonts/b612-mono-latin-400.woff2',
  'fonts/b612-mono-latin-700.woff2',
  'fonts/corinthia-latin-400.woff2',
  'fonts/fraunces-latin-opsz-normal.woff2',
  'fonts/inter-latin-wght-normal.woff2',
  'fonts/newsreader-latin-400.woff2',
  'fonts/newsreader-latin-500.woff2',
  'intro/wall_log.jpg',
  'intro/wall_map.jpg',
  'intro/wall_month.jpg',
  'intro/wall_more.jpg',
  'intro/wall_pay.jpg',
  'vendor/gsap/DrawSVGPlugin.min.js',
  'vendor/gsap/MotionPathPlugin.min.js',
  'vendor/gsap/gsap.min.js',
  'vendor/lenis/lenis.min.js',
  'vendor/maplibre/maplibre-gl-worker.mjs',
  'vendor/maplibre/maplibre-gl.css',
  'vendor/maplibre/maplibre-gl.mjs',
  'vendor/satellite/satellite.min.js',
  'vendor/three/three.module.min.js',
  'vendor/three/addons/BufferGeometryUtils.js',
  'vendor/three/addons/GLTFLoader.js',
].map(p => SCOPE + p).concat([
  'icon-192.png',
  'icon-512.png',
  'apple-touch-icon.png',
  'pdfjs/pdf.min.js',
  'pdfjs/pdf.worker.min.js',
].map(p => ROOT + p));

// One saved copy per file, under its address without ?b=…, so the newest download always replaces the older one.
const key = u => { const x = new URL(u, SCOPE); x.search = ''; x.hash = ''; return x.href; };

self.addEventListener('install', event => {
  self.skipWaiting();
  // fetch every file fresh; if one cannot be fetched, keep the copy saved by the previous build so nothing goes missing offline
  event.waitUntil(caches.open(CACHE).then(c => Promise.all(PRECACHE.map(u =>
    fetch(u, {cache: 'no-cache'}).then(r => { if(!r.ok) throw 0; return c.put(key(u), r) })
      .catch(() => caches.match(key(u), {ignoreSearch: true}).then(old => old ? c.put(key(u), old) : null).catch(() => null))))));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('pay-tracker-lab-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if(req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(fetch(req).then(res => {
    if(res.ok && res.type === 'basic'){ const copy = res.clone(); event.waitUntil(caches.open(CACHE).then(c => c.put(key(req.url), copy)).catch(() => {})) }
    return res;
  }).catch(() => caches.open(CACHE).then(c => c.match(key(req.url))).then(hit => hit || caches.match(req, {ignoreSearch: true})).then(hit => {
    if(hit) return hit;
    if(req.mode === 'navigate') return caches.match(SCOPE + 'index.html').then(f => f || caches.match(SCOPE));
    return Response.error();
  })));
});
