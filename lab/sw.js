// Pay Tracker lab: offline service worker, scoped to /lab/ only (the live app keeps its own).
// Network first for the app's files, so a new build arrives as soon as you are online; the saved copy is used when
// there is no signal, so the lab and its briefing map open in the air. Map tiles are saved separately by the map
// itself. Your data is never cached here: it lives in the browser's local storage on your device.

const BUILD = 149;                                    // set by tools/lab-offline.py from lab.js, so every build installs afresh
// One cache, updated in place. A new build overwrites each file as it downloads; a file that cannot be fetched or saved
// (no signal, or the phone short of space) keeps its earlier copy, so a half-finished update never leaves holes.
// (Builds up to 148 used a fresh cache per build and threw the old one away, which on a full phone lost files offline.)
const CACHE = 'pay-tracker-lab-files';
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

const OLD = k => k.startsWith('pay-tracker-lab-v');   // per-build caches from before

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil((async () => {
    const c = await caches.open(CACHE);
    // carry over whatever the old per-build cache holds, so nothing is lost if this download is cut short
    for(const k of (await caches.keys()).filter(OLD)){ try{ const o = await caches.open(k); for(const r of await o.keys()){ if(!(await c.match(r))){ const v = await o.match(r); if(v) await c.put(r, v) } } }catch(e){} }
    // then fetch every file fresh, four at a time; a failure keeps the copy already saved
    const list = PRECACHE.slice(); const one = async u => { for(let t = 0; t < 2; t++){ try{ const r = await fetch(u, {cache: 'no-cache'}); if(r.ok){ await c.put(key(u), r); return } }catch(e){} } };
    await Promise.all([0, 1, 2, 3].map(async () => { while(list.length) await one(list.shift()) }));
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // the old per-build caches go only once every file is in the new one
    try{ const c = await caches.open(CACHE); let all = true; for(const u of PRECACHE) if(!(await c.match(key(u)))){ all = false; break }
      if(all) for(const k of (await caches.keys()).filter(OLD)) await caches.delete(k) }catch(e){}
    await self.clients.claim();
  })());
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
