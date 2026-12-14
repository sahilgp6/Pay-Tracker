/* PIXEL WAR engine: software voxel-space renderer + sprite stacking.
   No 3D engine, no polygons: terrain is a heightmap raycast column by column
   into a 576x576 pixel buffer; vehicles are pixel sprites. */
(function () {
'use strict';
const N = 1024, M = N - 1;          // world size (wraps)
const QS = new URLSearchParams(location.search);
const REEL = QS.has('reel'), CAPTURE = QS.has('capture');   // reel: 1080x1920 portrait; capture: stepped clock
const B = REEL ? 920 : 576, HB = B / 2;          // render buffer (overscan for roll)
const VW = REEL ? 1080 : 800, VH = REEL ? 1920 : 800, SC = REEL ? 2.4 : 2;
const VIEW = VW;
// touch screens (phones): a finger steers, on-screen keys fire, boost, switch view and mute
const TOUCH = !REEL && ((window.matchMedia && matchMedia('(pointer: coarse)').matches) || 'ontouchstart' in window);
const MUTE_KEY = 'pw.mute';
const FOV = 70 * Math.PI / 180;
const FOCAL = REEL ? 360 : HB / Math.tan(FOV / 2);
const BAYER = [0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5].map(v => (v + .5) / 16);
const bay = (x, y) => BAYER[(y & 3) * 4 + (x & 3)];
const c8 = v => v < 0 ? 0 : v > 255 ? 255 : v | 0;
const rgb = (r, g, b) => (0xff000000 | c8(b) << 16 | c8(g) << 8 | c8(r)) >>> 0;
const hex = h => { h = h.replace('#', ''); return [parseInt(h.slice(0,2),16), parseInt(h.slice(2,4),16), parseInt(h.slice(4,6),16)]; };
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const wrapD = d => { d = ((d + N / 2) % N + N) % N - N / 2; return d; };
const wrapP = v => ((v % N) + N) % N;
const angD = (a, b) => { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
function hash3(x, y, t) { let h = (x * 374761393 + y * 668265263 + t * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }

/* ---------- seeded noise (tileable) ---------- */
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
function makeNoise(seed) {
  const r = rng(seed), P = new Float32Array(512 * 512);
  for (let i = 0; i < P.length; i++) P[i] = r();
  const vn = (x, y, per) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const x0 = ((xi % per) + per) % per, y0 = ((yi % per) + per) % per, x1 = (x0 + 1) % per, y1 = (y0 + 1) % per;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = P[y0 * 512 + x0], b = P[y0 * 512 + x1], c = P[y1 * 512 + x0], d = P[y1 * 512 + x1];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
  // fbm over world coords (0..N), cells = lattice count at octave 0
  const fbm = (x, y, cells, oct, gain = .5) => {
    let s = 0, a = 1, n = 0, c = cells;
    for (let o = 0; o < oct; o++) { s += vn(x / N * c, y / N * c, c) * a; n += a; a *= gain; c *= 2; }
    return s / n;
  };
  const ridged = (x, y, cells, oct) => {
    let s = 0, a = 1, n = 0, c = cells;
    for (let o = 0; o < oct; o++) { s += (1 - Math.abs(vn(x / N * c, y / N * c, c) * 2 - 1)) * a; n += a; a *= .5; c *= 2; }
    return s / n;
  };
  return { vn, fbm, ridged, r };
}

/* ---------- audio (synth SFX, no files) ---------- */
const Snd = {
  ac: null, master: null, eng: null, log: [],
  mark(k) { this.log.push([+(window.__pwT || 0).toFixed(3), k]); },
  muted: (() => { try { return localStorage.getItem(MUTE_KEY) === '1'; } catch (e) { return false; } })(),
  setMuted(m) {
    this.muted = !!m; try { localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0'); } catch (e) {}
    if (this.master) this.master.gain.value = this.muted ? 0 : .55;
  },
  init() {
    // iPhone: the context may start (or be left) suspended; every touch tries to wake it
    if (this.ac) { if (this.ac.state !== 'running') this.ac.resume().catch(() => {}); return; }
    try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch (e) {}   // follow the ring/silent switch
    const ac = this.ac = new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state !== 'running') ac.resume().catch(() => {});
    this.master = ac.createGain(); this.master.gain.value = this.muted ? 0 : .55; this.master.connect(ac.destination);
    const len = ac.sampleRate * 2, buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
    // engine bed: filtered noise + low osc
    const src = ac.createBufferSource(); src.buffer = buf; src.loop = true;
    const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 400;
    const g = ac.createGain(); g.gain.value = 0;
    const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 50;
    const og = ac.createGain(); og.gain.value = 0;
    const of = ac.createBiquadFilter(); of.type = 'lowpass'; of.frequency.value = 300;
    src.connect(f); f.connect(g); g.connect(this.master); o.connect(of); of.connect(og); og.connect(this.master);
    src.start(); o.start();
    this.eng = { f, g, o, og };
  },
  engine(level, pitch, kind) {
    if (!this.eng) return;
    const t = this.ac.currentTime, e = this.eng;
    e.g.gain.setTargetAtTime(level * .22, t, .1);
    e.f.frequency.setTargetAtTime(200 + pitch * 900, t, .1);
    e.og.gain.setTargetAtTime(level * (kind === 'air' ? .03 : .09), t, .1);
    e.o.frequency.setTargetAtTime(kind === 'heli' ? 20 + pitch * 6 : 38 + pitch * 40, t, .1);
  },
  burst(dur, freq, vol, q = 1, type = 'lowpass', sweep = 0) {
    if (!this.ac) return;
    const ac = this.ac, t = ac.currentTime;
    const s = ac.createBufferSource(); s.buffer = this.noise; s.playbackRate.value = .5 + Math.random();
    const f = ac.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * sweep), t + dur);
    const g = ac.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t, Math.random()); s.stop(t + dur + .05);
  },
  tone(f0, f1, dur, vol, type = 'square') {
    if (!this.ac) return;
    const ac = this.ac, t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + .02);
  },
  shot(kind) {
    this.mark('shot:' + kind);
    if (kind === 'cannon') { this.burst(.06, 2400, .25, 1, 'bandpass'); this.tone(320, 120, .05, .05); }
    else if (kind === 'shell') { this.burst(.5, 900, .7, .7, 'lowpass', .1); this.tone(90, 30, .35, .35, 'sine'); }
    else if (kind === 'rocket') { this.burst(.45, 1600, .35, 1.5, 'bandpass', .3); }
    else if (kind === 'torpedo') { this.tone(500, 90, .5, .12, 'sine'); this.burst(.3, 500, .2, 1, 'lowpass'); }
    else if (kind === 'enemy') { this.burst(.08, 1800, .08, 1, 'bandpass'); }
  },
  boom(big) { this.mark(big ? 'boom:big' : 'boom');  this.burst(big ? 1.6 : .7, big ? 700 : 1200, big ? .9 : .5, .6, 'lowpass', .08); this.tone(80, 25, big ? .9 : .4, big ? .5 : .25, 'sine'); },
  splash() { this.mark('splash');  this.burst(.9, 2500, .45, .5, 'highpass', .3); },
  hit() { this.mark('hit');  this.burst(.12, 3000, .3, 2, 'bandpass'); this.tone(900, 300, .1, .06); },
  view() { this.mark('view');  this.tone(660, 990, .07, .05); },
};

/* ---------- image helpers ---------- */
function loadImg(src) { return new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; }); }
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function silhouette(img, color) {
  const c = canvas(img.width, img.height), x = c.getContext('2d');
  x.drawImage(img, 0, 0); x.globalCompositeOperation = 'source-in'; x.fillStyle = color; x.fillRect(0, 0, c.width, c.height); return c;
}
function shadeCopy(img, mul) {
  const c = canvas(img.width, img.height), x = c.getContext('2d'); x.drawImage(img, 0, 0);
  x.globalCompositeOperation = 'source-atop'; x.fillStyle = `rgba(0,0,0,${1 - mul})`; x.fillRect(0, 0, c.width, c.height); return c;
}

/* ---------- procedural cloud puff sprites (pixel blobs) ---------- */
function makePuffs(seed, cols) {
  const r = rng(seed), out = [];
  const [c0, c1, c2, c3] = cols.map(hex);
  for (let k = 0; k < 6; k++) {
    const w = 40 + (r() * 20 | 0), h = 26 + (r() * 8 | 0), c = canvas(w, h), x = c.getContext('2d');
    const id = x.createImageData(w, h), d = new Uint32Array(id.data.buffer);
    const blobs = []; const nb = 4 + (r() * 4 | 0);
    for (let i = 0; i < nb; i++) blobs.push([w * (.2 + r() * .6), h * (.35 + r() * .35), 6 + r() * 9]);
    const den = (px, py) => { let m = 0; for (const [bx, by, br] of blobs) { const dd = 1 - Math.hypot(px - bx, (py - by) * 1.15) / br; if (dd > m) m = dd; } return py > h - 4 ? 0 : m; };
    for (let y = 0; y < h; y++) for (let x2 = 0; x2 < w; x2++) {
      const v = den(x2, y); if (v <= 0) continue;
      const lit = den(x2 - 2, y - 2) - den(x2 + 2, y + 2);
      const t = lit + (y / h) * -.5 + bay(x2, y) * .25;
      const c = t > .15 ? c0 : t > -.05 ? c1 : t > -.3 ? c2 : c3;
      d[y * w + x2] = rgb(c[0], c[1], c[2]);
    }
    x.putImageData(id, 0, 0); out.push(c);
  }
  return out;
}

function makeTopPuffs(seed, cols) {
  const r = rng(seed), out = [];
  const cc = cols.map(hex);
  for (let k = 0; k < 8; k++) {
    const w = 34 + (r() * 30 | 0), h = w, c = canvas(w, h), x = c.getContext('2d');
    const id = x.createImageData(w, h), d = new Uint32Array(id.data.buffer);
    const blobs = []; const nb = 5 + (r() * 6 | 0);
    for (let i = 0; i < nb; i++) { const a = r() * 6.28, rr = r() * w * .22; blobs.push([w / 2 + Math.cos(a) * rr, h / 2 + Math.sin(a) * rr, w * (.12 + r() * .14)]); }
    const den = (px, py) => { let m = 0; for (const [bx, by, br] of blobs) { const dd = 1 - ((px - bx) ** 2 + (py - by) ** 2) / (br * br); if (dd > m) m = dd; } return m; };
    for (let y = 0; y < h; y++) for (let x2 = 0; x2 < w; x2++) {
      const v = den(x2, y); if (v <= 0) continue;
      const lit = den(x2 - 2, y - 2) - den(x2 + 2, y + 2) + v * .5;
      const t = lit + bay(x2, y) * .18;
      const col = v < .12 ? cc[3] : t > .55 ? cc[0] : t > .25 ? cc[1] : t > -.05 ? cc[2] : cc[3];
      d[y * w + x2] = rgb(col[0], col[1], col[2]);
    }
    x.putImageData(id, 0, 0); c._sh = silhouette(c, 'rgba(8,24,60,0.32)'); out.push(c);
  }
  return out;
}

/* ================================================================ */
function start(G) {
  const cv = document.getElementById('game');
  cv.width = VW; cv.height = VH;
  if (REEL) { const bk = document.querySelector('.back'); if (bk) bk.remove(); }
  const pad = {};
  if (TOUCH) { // phones: a handheld-style deck under the game. Analog stick on the left, round keys on the right,
               // shoulder keys and small keys along the bottom. Each key keeps its own finger, so you can steer and fire at once.
    document.documentElement.classList.add('pw-touch');
    const deck = document.createElement('div'); deck.className = 'deck';
    deck.innerHTML = '<div class="joy" aria-label="Stick"><div class="gate"></div><div class="cap"><i></i></div></div><div class="minis"></div>';
    document.body.appendChild(deck);
    const key = (cls, label, onDown, onUp, where = deck) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'pk ' + cls; b.innerHTML = '<span>' + label + '</span>';
      let id = null;
      b.addEventListener('pointerdown', e => {
        e.stopPropagation(); e.preventDefault(); Snd.init(); id = e.pointerId;
        try { b.setPointerCapture(e.pointerId); } catch (err) {}
        b.classList.add('on'); onDown && onDown();
      });
      const up = e => { if (e.pointerId !== id) return; id = null; b.classList.remove('on'); onUp && onUp(); };
      b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up);
      b.addEventListener('contextmenu', e => e.preventDefault());
      where.appendChild(b); return b;
    };
    const label = (b, t) => { b.firstChild.textContent = t; };
    const minis = deck.querySelector('.minis');
    pad.fire = key('pk-fire', 'FIRE', () => { S.input.tfire = true; }, () => { S.input.tfire = false; });
    pad.boost = key('pk-boost', 'BOOST', () => { S.input.tboost = true; }, () => { S.input.tboost = false; });
    pad.view = key('pk-view sh sh-r', 'VIEW', () => setView((S.view + 1) % 3));
    if (G.kind === 'air') pad.roll = key('pk-roll pk-aux', 'ROLL', () => { if (!P.rollAnim) P.rollAnim = (S.input.mx < 0 ? -1 : 1) * 1e-6; });
    if (G.kind === 'sub') pad.dive = key('pk-dive pk-aux', 'DIVE', () => { P.dive = P.dive ? 0 : 1; Snd.splash(); label(pad.dive, P.dive ? 'SURFACE' : 'DIVE'); });
    pad.games = key('pk-mini', 'GAMES', () => { document.documentElement.classList.add('fd-out'); setTimeout(() => { location.href = '../index.html'; }, 240); }, null, minis);
    pad.mute = key('pk-mini', Snd.muted ? 'SOUND' : 'MUTE', () => { Snd.setMuted(!Snd.muted); label(pad.mute, Snd.muted ? 'SOUND' : 'MUTE'); }, null, minis);
    pad.label = label;
  }
  if (REEL) { cv.style.width = 'auto'; cv.style.height = '100vh'; cv.style.aspectRatio = '9 / 16'; }
  const ctx = cv.getContext('2d'); ctx.imageSmoothingEnabled = false;
  const low = canvas(B, B), lctx = low.getContext('2d'); lctx.imageSmoothingEnabled = false;
  const img = lctx.createImageData(B, B), buf = new Uint32Array(img.data.buffer);
  const zbuf = new Float32Array(B * B);
  const ybuf = new Int32Array(B);

  /* ---------- world bake ---------- */
  const noise = makeNoise(G.seed || 1);
  const H = new Float32Array(N * N), C = new Uint32Array(N * N), WATER = new Uint8Array(N * N);
  const SEA = G.sea;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) H[y * N + x] = G.terrain(x, y, noise);
  const out = [0, 0, 0];
  const water = G.water.map(hex), foam = hex(G.foam || '#e9f6ff');
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x, h = H[i];
    const hl = H[((y - 1) & M) * N + ((x - 1) & M)], hr = H[((y + 1) & M) * N + ((x + 1) & M)];
    const slope = Math.abs(H[y * N + ((x + 1) & M)] - H[y * N + ((x - 1) & M)]) + Math.abs(H[((y + 1) & M) * N + x] - H[((y - 1) & M) * N + x]);
    const b = bay(x, y);
    if (h <= SEA) {
      WATER[i] = 1;
      const depth = SEA - h, n = noise.fbm(x, y, 64, 2);
      const t = depth / G.waterDepth + (b - .5) * .22 + (n - .5) * .12;
      const k = clamp(Math.floor(t * (water.length - 1) + .5), 0, water.length - 1);
      let c = water[k];
      if (depth < G.foamDepth && n + b * .4 > .55) c = foam;
      C[i] = rgb(c[0], c[1], c[2]);
    } else {
      G.paint({ x, y, h, slope, b, sea: SEA, noise }, out);
      let sh = 1 + (hl - hr) * (G.shadeK || .09);
      sh = Math.floor(clamp(sh, .55, 1.35) * 7 + b * .7 + .15) / 7;
      C[i] = rgb(out[0] * sh, out[1] * sh, out[2] * sh);
    }
  }
  const groundH = (x, y) => { // bilinear, water flat
    x = wrapP(x); y = wrapP(y);
    const xi = x | 0, yi = y | 0, fx = x - xi, fy = y - yi;
    const a = Math.max(SEA, H[yi * N + xi]), b2 = Math.max(SEA, H[yi * N + ((xi + 1) & M)]);
    const c = Math.max(SEA, H[((yi + 1) & M) * N + xi]), d = Math.max(SEA, H[((yi + 1) & M) * N + ((xi + 1) & M)]);
    return lerp(lerp(a, b2, fx), lerp(c, d, fx), fy);
  };
  const isWater = (x, y, margin = 0) => { const i = ((wrapP(y) | 0) * N) + (wrapP(x) | 0); return WATER[i] && SEA - H[i] >= margin; };
  const stamp = (x, y, r, col, chance = 1) => { // scorch / track marks into the colour map
    const c = hex(col);
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > r * r) continue;
      const i = ((wrapP(y + dy) | 0) * N) + (wrapP(x + dx) | 0);
      if (WATER[i] || Math.random() > chance) continue;
      const o = C[i], k = r ? .55 : .3; C[i] = rgb(lerp(o & 255, c[0], k), lerp(o >> 8 & 255, c[1], k), lerp(o >> 16 & 255, c[2], k));
    }
  };

  /* clouds: density map -> colour map + shadow mask */
  const CC = new Uint32Array(N * N), CS = new Uint8Array(N * N);
  const cl = G.clouds || { cover: .55, cells: 10 };
  {
    const D = new Float32Array(N * N), cn = makeNoise((G.seed || 1) * 7 + 3);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) D[y * N + x] = cn.fbm(x, y, cl.cells, 3, .5) * .85 + cn.fbm(x, y, cl.cells * 6, 2) * .15 - (1 - cl.cover) * .62 - .19;
    const cc = (cl.colors || ['#ffffff', '#eef4fb', '#c9d8ee', '#9db3d9']).map(hex);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x, v = D[i]; if (v <= 0) continue;
      CS[i] = 1;
      const lit = D[((y - 2) & M) * N + ((x - 2) & M)] - D[((y + 2) & M) * N + ((x + 2) & M)];
      const t = lit * 22 + Math.min(v * 25, 1) * .55 + bay(x, y) * .12 - .1;
      const c = t > .45 ? cc[0] : t > .1 ? cc[1] : t > -.25 ? cc[2] : cc[3];
      CC[i] = rgb(c[0], c[1], c[2]);
    }
    // 3D puffs from density peaks
    G._puffs = [];
    const pr = rng(G.seed * 13 + 1);
    for (let y = 0; y < N; y += 14) for (let x = 0; x < N; x += 14) {
      const v = D[y * N + x]; if (v < .035) continue;
      G._puffs.push({ x: x + pr() * 10, y: y + pr() * 10, z: (cl.alt || 70) + pr() * 14, s: .35 + Math.min(v * 7, .8) + pr() * .25, k: pr() * 6 | 0 });
    }
  }
  const puffImgs = makePuffs(G.seed * 3 + 2, cl.colors || ['#ffffff', '#eef4fb', '#c9d8ee', '#9db3d9']);
  const topPuffs = makeTopPuffs(G.seed * 3 + 5, cl.colors || ['#ffffff', '#eef4fb', '#c9d8ee', '#9db3d9']);

  /* sky LUT */
  const SKY_OFF = B * 2, skyLUT = new Uint32Array(SKY_OFF * 2 * 4);
  { const st = G.sky.map(s => [s[0], hex(s[1])]);
    for (let yy = -SKY_OFF; yy < SKY_OFF; yy++) for (let bx = 0; bx < 4; bx++) {
      const t0 = clamp(-yy / (B * .75), 0, 1);
      // banded + dithered
      const t = Math.floor(t0 * 14 + BAYER[(yy & 3) * 4 + bx]) / 14;
      let a = st[0], b = st[st.length - 1];
      for (let k = 0; k < st.length - 1; k++) if (t >= st[k][0] && t <= st[k + 1][0]) { a = st[k]; b = st[k + 1]; break; }
      const u = (t - a[0]) / Math.max(1e-6, b[0] - a[0]);
      skyLUT[(yy + SKY_OFF) * 4 + bx] = rgb(lerp(a[1][0], b[1][0], u), lerp(a[1][1], b[1][1], u), lerp(a[1][2], b[1][2], u));
    } }
  const fogC = hex(G.fog);

  /* ---------- state ---------- */
  const S = {
    t: 0, view: 0, score: 0, hp: 100, dead: 0, wave: 1, kills: 0, shake: 0, flash: 0, msg: '', msgT: 0,
    p: { x: G.start ? G.start[0] : 512, y: G.start ? G.start[1] : 512, z: 0, yaw: -Math.PI / 2, pitch: 0, roll: 0, speed: 0, vz: 0, rollAnim: 0, cool: 0, alt: 0, dive: 0, gunYaw: 0, recoil: 0, rotor: 0 },
    cam: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, horizon: HB },
    enemies: [], shots: [], parts: [], trails: [[], []],
    input: { mx: 0, my: 0, down: false, boost: false, keys: {} },
  };
  G.S = S; window.PW_STATE = S;
  const P = S.p;
  // find a valid start
  const validFor = (kind, x, y) => kind === 'sea' || kind === 'sub' ? isWater(x, y, G.minDepth || 1.2) && isWater(x + 12, y, 1) && isWater(x - 12, y, 1) && isWater(x, y + 12, 1) && isWater(x, y - 12, 1)
    : kind === 'ground' ? !isWater(x, y) && groundH(x, y) < (G.maxGround || 999) : true;
  { const r = rng(G.seed * 5 + 9); let tries = 0;
    while (!validFor(G.kind === 'air' || G.kind === 'heli' ? 'air' : G.kind, P.x, P.y) && tries++ < 5000) { P.x = r() * N; P.y = r() * N; } }
  P.z = G.kind === 'air' ? G.cruise : G.kind === 'heli' ? groundH(P.x, P.y) + 30 : groundH(P.x, P.y);
  P.speed = G.kind === 'air' ? G.speed : 0;

  /* ---------- sprites ---------- */
  const SPR = {};
  const loadAll = Promise.all(Object.entries(G.sprites).map(async ([k, src]) => { SPR[k] = await loadImg(src); }));

  /* ---------- input ---------- */
  const rect = () => cv.getBoundingClientRect();
  const setPtr = (cx, cy) => { const r = rect(); S.input.mx = clamp(((cx - r.left) / r.width) * 2 - 1, -1, 1); S.input.my = clamp(((cy - r.top) / r.height) * 2 - 1, -1, 1); };
  // Touch: the analog stick on the deck. Its value is the thumb's offset from the stick's centre, -1..1 each way, and it
  // springs back to the centre when you let go. Overhead: push the way to go (further is faster). Chase and cockpit:
  // left and right turn; like a flight stick, pull back (down) for nose up and push forward (up) for nose down.
  // A mouse works as before: point to steer, hold to fire, right button to boost.
  const fingerish = e => e.pointerType === 'touch' || e.pointerType === 'pen';
  let steerId = null;
  const joy = TOUCH ? document.querySelector('.deck .joy') : null, cap = joy && joy.querySelector('.cap');
  const joyMove = e => {
    const r = joy.getBoundingClientRect(), R = r.width * .34;
    let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2); const d = Math.hypot(dx, dy);
    if (d > R) { dx *= R / d; dy *= R / d; }
    S.input.mx = dx / R; S.input.my = dy / R; cap.style.transform = `translate(${dx}px,${dy}px)`;
  };
  if (joy) {
    joy.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation(); Snd.init();
      if (steerId != null) return;
      steerId = e.pointerId; try { joy.setPointerCapture(e.pointerId); } catch (err) {}
      joy.classList.add('on'); joyMove(e);
    });
    joy.addEventListener('pointermove', e => { if (e.pointerId === steerId) joyMove(e); });
    const joyUp = e => { if (e.pointerId !== steerId) return; steerId = null; joy.classList.remove('on'); cap.style.transform = ''; };
    joy.addEventListener('pointerup', joyUp); joy.addEventListener('pointercancel', joyUp); joy.addEventListener('lostpointercapture', joyUp);
  }
  addEventListener('pointermove', e => { if (!fingerish(e)) setPtr(e.clientX, e.clientY); }, { passive: true });
  cv.addEventListener('pointerdown', e => {
    if (fingerish(e)) return;
    Snd.init(); setPtr(e.clientX, e.clientY); if (e.button === 2) S.input.boost = true; else S.input.down = true;
  });
  const release = (e, cancel) => {
    if (e.pointerId === steerId) return;
    if (fingerish(e)) return;
    if (cancel) { S.input.down = false; S.input.boost = false; } else if (e.button === 2) S.input.boost = false; else S.input.down = false;
  };
  addEventListener('pointerup', e => release(e, false));
  addEventListener('pointercancel', e => release(e, true));
  addEventListener('blur', () => { S.input.down = S.input.boost = S.input.tfire = S.input.tboost = false; S.input.keys = {}; });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Snd.ac && Snd.ac.state !== 'running') Snd.ac.resume().catch(() => {}); });
  cv.addEventListener('contextmenu', e => e.preventDefault());
  addEventListener('keydown', e => {
    Snd.init(); S.input.keys[e.code] = true;
    if (e.code === 'Space') { e.preventDefault(); setView((S.view + 1) % 3); }
    if (e.code === 'Digit1') setView(0); if (e.code === 'Digit2') setView(1); if (e.code === 'Digit3') setView(2);
    if (e.code === 'KeyQ' && G.kind === 'air' && !P.rollAnim) P.rollAnim = -1e-6;
    if (e.code === 'KeyE' && G.kind === 'air' && !P.rollAnim) P.rollAnim = 1e-6;
    if (e.code === 'KeyC' && G.kind === 'sub') { P.dive = P.dive ? 0 : 1; Snd.splash(); }
    if (e.code === 'KeyM') { Snd.setMuted(!Snd.muted); if (pad.mute) pad.label(pad.mute, Snd.muted ? 'SOUND' : 'MUTE'); }
  });
  addEventListener('keyup', e => { S.input.keys[e.code] = false; });
  // URL params for capture: ?view=1&auto=1
  const qp = new URLSearchParams(location.search);
  if (qp.has('view')) S.view = +qp.get('view');
  const AUTO = qp.has('auto');
  function setView(v) { if (v === S.view) return; S.view = v; S.hintT = S.t; S.swT = .3; Snd.view(); if (v !== 0) { S.cam.yaw = P.yaw; } }

  /* ---------- enemies ---------- */
  const er = rng((G.seed || 1) * 31 + 7);
  function spawnEnemy() {
    const kind = G.enemy.kind;
    for (let t = 0; t < 400; t++) {
      const a = er() * Math.PI * 2, d = 140 + er() * 220, x = wrapP(P.x + Math.cos(a) * d), y = wrapP(P.y + Math.sin(a) * d);
      if (!validFor(kind, x, y)) continue;
      const e = { x, y, z: 0, yaw: er() * 6.28, speed: G.enemy.speed * (.7 + er() * .6), hp: G.enemy.hp, cool: 1 + er() * 2, tx: x, ty: y, hit: 0, bank: 0 };
      e.z = kind === 'air' ? G.cruise + (er() - .5) * 40 : groundH(x, y) + (G.enemy.lift || 0);
      S.enemies.push(e); return;
    }
  }
  for (let i = 0; i < G.enemy.count; i++) spawnEnemy();

  /* ---------- particles ---------- */
  const FIRE = ['#fff7c2', '#ffd75a', '#ff9a2e', '#e8501f', '#8e2a1a', '#3a2622'].map(hex);
  function addPart(x, y, z, vx, vy, vz, life, type, size) { S.parts.push({ x, y, z, vx, vy, vz, life, max: life, type, size }); }
  function explode(x, y, z, big, onWater) {
    const n = big ? 46 : 18;
    if (onWater) {
      for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, s = Math.random() * (big ? 9 : 5); addPart(x, y, z, Math.cos(a) * s, Math.sin(a) * s, 10 + Math.random() * (big ? 30 : 16), 1 + Math.random(), 'water', big ? 3 : 2); }
      Snd.splash();
    }
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28, s = Math.random() * (big ? 14 : 8);
      addPart(x, y, z, Math.cos(a) * s, Math.sin(a) * s, Math.random() * (big ? 14 : 8), .5 + Math.random() * .7, 'fire', big ? 3.2 : 2);
    }
    for (let i = 0; i < (big ? 22 : 8); i++) { const a = Math.random() * 6.28, s = Math.random() * 4; addPart(x, y, z + 2, Math.cos(a) * s, Math.sin(a) * s, 3 + Math.random() * 5, 2 + Math.random() * 2, 'smoke', big ? 3 : 2); }
    if (big) for (let i = 0; i < 12; i++) { const a = Math.random() * 6.28, s = 6 + Math.random() * 14; addPart(x, y, z, Math.cos(a) * s, Math.sin(a) * s, 10 + Math.random() * 20, 1.4, 'debris', 1); }
    if (!onWater && z - groundH(x, y) < 4) stamp(x, y, big ? 5 : 3, G.scorch || '#2a2420', .8);
    Snd.boom(big);
    if (big) S.shake = Math.max(S.shake, .5);
  }

  /* ---------- weapons ---------- */
  function fire() {
    const W = G.weapon;
    if (P.cool > 0 || S.dead) return;
    P.cool = W.reload;
    // aim assist: nearest enemy in a forward cone
    let aimYaw = P.yaw, aimPitch = G.kind === 'air' ? P.pitch : 0, best = W.assist || .2, bestD = 0;
    const ox = P.x + Math.cos(P.yaw) * 3, oy = P.y + Math.sin(P.yaw) * 3, oz = P.z + (W.muzzleZ || 0);
    for (const e of S.enemies) {
      const dx = wrapD(e.x - ox), dy = wrapD(e.y - oy), d = Math.hypot(dx, dy);
      if (d > W.range) continue;
      const a = Math.atan2(dy, dx), da = Math.abs(angD(P.yaw, a));
      if (da < best) { best = da; aimYaw = a; aimPitch = Math.atan2(e.z - oz, d); bestD = d; }
    }
    const sp = W.speed;
    const shotsN = W.spread ? 2 : 1;
    for (let k = 0; k < shotsN; k++) {
      const side = shotsN > 1 ? (k ? 1 : -1) * (W.spread) : 0;
      const sx = ox + Math.cos(P.yaw + Math.PI / 2) * side, sy = oy + Math.sin(P.yaw + Math.PI / 2) * side;
      const s = { x: sx, y: sy, z: oz, vx: Math.cos(aimYaw) * Math.cos(aimPitch) * sp, vy: Math.sin(aimYaw) * Math.cos(aimPitch) * sp, vz: Math.sin(aimPitch) * sp + (W.loft || 0), life: W.range / sp * 1.3, mine: true, type: W.type, dmg: W.dmg, grav: W.grav || 0 };
      if (G.kind !== 'air') { s.vx += Math.cos(P.yaw) * P.speed; s.vy += Math.sin(P.yaw) * P.speed; }
      if (s.grav) s.vz += s.grav * (bestD || W.range * .5) / sp * .5;
      S.shots.push(s);
    }
    Snd.shot(W.sound);
    P.recoil = 1;
    if (W.type === 'shell' || (W.type === 'gun' && G.kind !== 'air')) for (let i = 0; i < 8; i++) addPart(ox + Math.cos(P.yaw) * 4, oy + Math.sin(P.yaw) * 4, oz, Math.cos(P.yaw) * 6 + (Math.random() - .5) * 4, Math.sin(P.yaw) * 6 + (Math.random() - .5) * 4, Math.random() * 3, .25 + Math.random() * .2, 'fire', 2);
    if (W.type === 'shell') for (let i = 0; i < 6; i++) addPart(ox, oy, oz, (Math.random() - .5) * 5, (Math.random() - .5) * 5, 2 + Math.random() * 3, 1.5, 'dust', 3);
  }
  function enemyFire(e) {
    const dx = wrapD(P.x - e.x), dy = wrapD(P.y - e.y), dz = P.z - e.z, d = Math.hypot(dx, dy, dz);
    const sp = G.enemy.shotSpeed || 90, lead = d / sp;
    const tx = dx + Math.cos(P.yaw) * P.speed * lead * .7, ty = dy + Math.sin(P.yaw) * P.speed * lead * .7;
    const dd = Math.hypot(tx, ty, dz), spread = .05;
    S.shots.push({ x: e.x, y: e.y, z: e.z + 2, vx: tx / dd * sp + (Math.random() - .5) * sp * spread, vy: ty / dd * sp + (Math.random() - .5) * sp * spread, vz: dz / dd * sp, life: d / sp + .5, mine: false, type: G.enemy.shot || 'enemy', dmg: G.enemy.dmg || 8, grav: 0 });
    Snd.shot('enemy');
  }

  /* ---------- update ---------- */
  function update(dt) {
    S.t += dt;
    const I = S.input, K = I.keys;
    const kx = (K.KeyD || K.ArrowRight ? 1 : 0) - (K.KeyA || K.ArrowLeft ? 1 : 0);
    const ky = (K.KeyS || K.ArrowDown ? 1 : 0) - (K.KeyW || K.ArrowUp ? 1 : 0);
    const boost = I.boost || I.tboost || K.ShiftLeft || K.ShiftRight;
    let firing = I.down || I.tfire || K.KeyF || K.Enter;
    let mx = I.mx, my = I.my;
    if (TOUCH && steerId == null) {   // finger lifted: chase and cockpit fly straight and level; overhead keeps going the same way
      if (S.view === 0) { mx = Math.cos(P.yaw) * .6; my = Math.sin(P.yaw) * .6; } else { mx = 0; my = 0; }
      I.mx = mx; I.my = my;
    }
    if (AUTO) { mx = Math.sin(S.t * .4) * .45; my = Math.sin(S.t * .23) * .25; firing = S.enemies.some(e => Math.hypot(wrapD(e.x - P.x), wrapD(e.y - P.y)) < G.weapon.range * .8); }
    const top = S.view === 0;
    P.cool -= dt; P.recoil = Math.max(0, P.recoil - dt * 4);

    if (S.dead > 0) {
      S.dead -= dt;
      if (S.dead <= 0) { S.dead = 0; S.hp = 100;   // exactly 0: a small negative left over would read as still dead (craft hidden, guns locked)
 S.msg = 'BACK IN THE FIGHT'; S.msgT = 2; P.z = G.kind === 'air' ? G.cruise : P.z; }
    } else {
      // steering input (pointer + keys), -1..1
      let steer, lift;
      if (top) {
        // overhead: turn toward the pointer
        const want = Math.atan2(my, mx), mag = Math.hypot(mx, my);
        steer = mag > .08 ? clamp(angD(P.yaw, want) * 1.6, -1, 1) : 0;
        lift = 0;
        if (kx) steer = kx;
      } else {
        steer = Math.abs(mx) > .04 ? mx * 1.25 : 0; lift = TOUCH ? my : -my;   // touch stick: pull down = nose up
        if (kx) steer = kx;
      }
      if (ky) lift = -ky;
      const kind = G.kind;
      if (kind === 'air') {
        const tgtRoll = clamp(steer, -1, 1) * 1.15;
        P.roll += (tgtRoll - P.roll) * Math.min(1, dt * 3);
        let tgtPitch = top ? clamp((G.cruise - P.z) * .02, -.4, .4) + lift * .5 : clamp(lift, -1, 1) * .55;
        P.pitch += (tgtPitch - P.pitch) * Math.min(1, dt * 2.2);
        P.yaw += Math.sin(P.roll) * dt * 1.25;
        const tgtSpeed = boost ? G.speed * 1.7 : G.speed;
        P.speed += (tgtSpeed - P.speed) * dt * 1.5;
        if (P.rollAnim) { P.rollAnim += Math.sign(P.rollAnim) * dt * 9; if (Math.abs(P.rollAnim) > Math.PI * 2) P.rollAnim = 0; }
        P.x += Math.cos(P.yaw) * Math.cos(P.pitch) * P.speed * dt; P.y += Math.sin(P.yaw) * Math.cos(P.pitch) * P.speed * dt;
        P.z += Math.sin(P.pitch) * P.speed * dt;
        const g = groundH(P.x, P.y);
        if (P.z < g + 4) { P.z = g + 4; P.pitch = Math.abs(P.pitch); damage(15, true); }
        P.z = Math.min(P.z, G.ceiling || 200);
        // wingtip contrails
        const ca = Math.cos(P.yaw + Math.PI / 2), sa = Math.sin(P.yaw + Math.PI / 2), w = 3.6, rr = P.roll + P.rollAnim;
        for (let k = 0; k < 2; k++) {
          const sd = k ? 1 : -1, tr = S.trails[k];
          tr.push({ x: P.x + ca * w * sd * Math.cos(rr) - Math.cos(P.yaw) * 2, y: P.y + sa * w * sd * Math.cos(rr) - Math.sin(P.yaw) * 2, z: P.z - Math.sin(rr) * w * sd, t: S.t });
          while (tr.length && S.t - tr[0].t > 2.2) tr.shift();
        }
      } else if (kind === 'heli') {
        const fwd = top ? (Math.hypot(mx, my) > .2 ? Math.min(1, Math.hypot(mx, my) * 1.3) : 0) : clamp(.55 + (boost ? .45 : 0) - (K.KeyS ? .55 : 0), 0, 1);
        const tgtSpeed = (boost ? 1.35 : 1) * G.speed * fwd;
        P.speed += (tgtSpeed - P.speed) * dt * 1.6;
        P.yaw += clamp(steer, -1, 1) * dt * 1.5;
        P.roll += (clamp(steer, -1, 1) * .45 - P.roll) * dt * 3;
        P.pitch += (-(P.speed / G.speed) * .22 - P.pitch) * dt * 3;
        const g = groundH(P.x, P.y);
        let tgtAlt = P.alt || 26;
        if (!top) tgtAlt += lift * 30 * dt * 2; else tgtAlt += (K.KeyW ? 1 : K.KeyS ? -1 : 0) * 25 * dt;
        P.alt = clamp(tgtAlt, 8, 90);
        const tz = g + P.alt;
        P.z += (tz - P.z) * dt * 2;
        P.x += Math.cos(P.yaw) * P.speed * dt; P.y += Math.sin(P.yaw) * P.speed * dt;
        P.rotor += dt * 28;
        if (P.z - g < 14 && Math.random() < .25) { const a = Math.random() * 6.28; addPart(P.x + Math.cos(a) * 6, P.y + Math.sin(a) * 6, g + .5, Math.cos(a) * 8, Math.sin(a) * 8, 1, .8, isWater(P.x, P.y) ? 'water' : 'dust', 2); }
      } else { // ground / sea / sub
        const throttle = top ? (Math.hypot(mx, my) > .15 ? Math.min(1, Math.hypot(mx, my) * 1.4) : 0) : (K.KeyS ? -.4 : 1);
        let tgtSpeed = G.speed * throttle * (boost ? 1.4 : 1);
        if (kind === 'sub' && P.dive) tgtSpeed *= .7;
        P.speed += (tgtSpeed - P.speed) * dt * (kind === 'ground' ? 1.8 : .6);
        P.yaw += clamp(steer, -1, 1) * dt * G.turn * (kind === 'ground' ? 1 : clamp(Math.abs(P.speed) / G.speed + .25, 0, 1));
        const nx = P.x + Math.cos(P.yaw) * P.speed * dt, ny = P.y + Math.sin(P.yaw) * P.speed * dt;
        const okAt = (x, y) => kind === 'ground' ? !isWater(x, y, .4) && Math.abs(groundH(x, y) - groundH(P.x, P.y)) < 2.2 : isWater(x, y, G.minDepth || 1.2);
        const ax = nx + Math.cos(P.yaw) * (G.bow || 4), ay = ny + Math.sin(P.yaw) * (G.bow || 4);
        if (okAt(ax, ay)) { P.x = nx; P.y = ny; } else { P.speed *= .3; if (Math.random() < .05 && kind !== 'ground') Snd.hit(); }
        if (kind === 'ground') {
          P.z = groundH(P.x, P.y);
          const fx = Math.cos(P.yaw), fy = Math.sin(P.yaw);
          P.pitch += (Math.atan2(groundH(P.x + fx * 3, P.y + fy * 3) - groundH(P.x - fx * 3, P.y - fy * 3), 6) - P.pitch) * dt * 6;
          P.roll += (Math.atan2(groundH(P.x - fy * 3, P.y + fx * 3) - groundH(P.x + fy * 3, P.y - fx * 3), 6) - P.roll) * dt * 6;
          if (Math.abs(P.speed) > 1) {
            for (const sd of [-1, 1]) stamp(P.x - fy * 2.2 * sd - fx * 3, P.y + fx * 2.2 * sd - fy * 3, 0, G.track || '#6b5638', .5);
            if (Math.random() < .5) addPart(P.x - fx * 5 + (Math.random() - .5) * 4, P.y - fy * 5 + (Math.random() - .5) * 4, P.z + .5, -fx * 2, -fy * 2, 1 + Math.random() * 2, 1.2, 'dust', 2.2);
          }
        } else {
          const sw = G.swell || .05;
          P.z = SEA - (kind === 'sub' ? P.dive * 2.2 : 0);
          P.pitch = Math.sin(S.t * 1.1) * sw; P.roll = Math.sin(S.t * .8 + 1) * sw * 1.6 + clamp(steer, -1, 1) * -.04;
          if (Math.abs(P.speed) > 1 && Math.random() < (kind === 'sub' && P.dive ? .3 : .9)) {
            const fx = Math.cos(P.yaw), fy = Math.sin(P.yaw), L = G.stern || 10;
            for (const sd of [-1, 1]) addPart(P.x - fx * L - fy * sd * 2, P.y - fy * L + fx * sd * 2, SEA + .2, -fy * sd * 3 - fx * 2, fx * sd * 3 - fy * 2, 0, 2.6, 'wake', 2);
            addPart(P.x + fx * (G.bow || 8) * .9, P.y + fy * (G.bow || 8) * .9, SEA + .2, -fy * 4 * (Math.random() > .5 ? 1 : -1), fx * 4, 0, 1.2, 'wake', 1.5);
          }
        }
      }
      P.x = wrapP(P.x); P.y = wrapP(P.y);
      if (firing && !(G.kind === 'sub' && P.dive && G.weapon.type !== 'torpedo')) fire();
      Snd.engine(.6 + (boost ? .4 : 0), Math.abs(P.speed) / (G.speed * 1.7), G.kind);
    }

    /* enemies */
    for (const e of S.enemies) {
      const kind = G.enemy.kind;
      const dx = wrapD(P.x - e.x), dy = wrapD(P.y - e.y), d = Math.hypot(dx, dy);
      if (Math.hypot(wrapD(e.tx - e.x), wrapD(e.ty - e.y)) < 15 || er() < .002) {
        const a = er() * 6.28, r = 30 + er() * 120;
        e.tx = wrapP(e.x + Math.cos(a) * r); e.ty = wrapP(e.y + Math.sin(a) * r);
        if (d < 260 && er() < .6) { e.tx = wrapP(P.x + (er() - .5) * 80); e.ty = wrapP(P.y + (er() - .5) * 80); }
      }
      const want = Math.atan2(wrapD(e.ty - e.y), wrapD(e.tx - e.x)), da = angD(e.yaw, want);
      e.yaw += clamp(da, -1, 1) * dt * (kind === 'air' ? 1.2 : .9);
      e.bank += (clamp(da, -1, 1) * .8 - e.bank) * dt * 2;
      const nx = e.x + Math.cos(e.yaw) * e.speed * dt, ny = e.y + Math.sin(e.yaw) * e.speed * dt;
      if (kind === 'air') { e.x = nx; e.y = ny; e.z += (Math.max(groundH(e.x, e.y) + 25, G.cruise + Math.sin(S.t * .3 + e.tx) * 25) - e.z) * dt * .5; }
      else if (validFor(kind === 'sea' ? 'seaE' : kind, nx, ny) && (kind !== 'sea' || isWater(nx + Math.cos(e.yaw) * 6, ny + Math.sin(e.yaw) * 6, 1))) { e.x = nx; e.y = ny; e.z = groundH(e.x, e.y) + (G.enemy.lift || 0); }
      else { e.yaw += 1.5; e.tx = e.x; e.ty = e.y; }
      if (kind === 'ground' && er() < .2) stamp(e.x, e.y, 1, G.track || '#6b5638', .15);
      if (kind === 'sea' && er() < .18) addPart(e.x - Math.cos(e.yaw) * 6, e.y - Math.sin(e.yaw) * 6, SEA + .2, 0, 0, 0, 1.8, 'wake', 1.5);
      e.x = wrapP(e.x); e.y = wrapP(e.y);
      e.cool -= dt; e.hit = Math.max(0, e.hit - dt * 4);
      const sub = G.kind === 'sub' && P.dive;
      if (e.cool <= 0 && d < (G.enemy.range || 220) && !S.dead && !sub) { e.cool = G.enemy.reload * (.7 + er() * .6); enemyFire(e); }
    }

    /* shots */
    for (let i = S.shots.length - 1; i >= 0; i--) {
      const s = S.shots[i];
      s.vz -= s.grav * dt;
      s.x = wrapP(s.x + s.vx * dt); s.y = wrapP(s.y + s.vy * dt); s.z += s.vz * dt; s.life -= dt;
      if (s.type === 'rocket' && Math.random() < .8) addPart(s.x, s.y, s.z, 0, 0, .5, .7, 'smoke', 1.3);
      if (s.type === 'torpedo') { s.z = SEA - .3; if (Math.random() < .7) addPart(s.x, s.y, SEA + .2, (Math.random() - .5) * 2, (Math.random() - .5) * 2, 0, 1.6, 'wake', 1.2); }
      if (s.type === 'flak' && s.life < .05) { explode(s.x, s.y, s.z, false, false); }
      const g = groundH(s.x, s.y);
      let dead = s.life <= 0;
      if (s.type === 'torpedo' && !isWater(s.x, s.y, .3)) { explode(s.x, s.y, g, false, false); dead = true; }
      else if (s.z <= g && s.type !== 'torpedo') { explode(s.x, s.y, g, false, isWater(s.x, s.y)); dead = true; }
      if (!dead && s.mine) {
        for (const e of S.enemies) {
          const r = G.enemy.radius || 7;
          if (Math.abs(wrapD(e.x - s.x)) < r && Math.abs(wrapD(e.y - s.y)) < r && Math.abs(e.z - s.z) < r * 1.2) {
            e.hp -= s.dmg; e.hit = 1; dead = true; Snd.hit();
            addPart(s.x, s.y, s.z, 0, 0, 2, .3, 'fire', 2);
            if (e.hp <= 0) { kill(e); }
            break;
          }
        }
      } else if (!dead && !S.dead) {
        const r = G.hitR || 6;
        if (Math.abs(wrapD(P.x - s.x)) < r && Math.abs(wrapD(P.y - s.y)) < r && Math.abs(P.z - s.z) < r * 1.5) { damage(s.dmg); dead = true; }
      }
      if (dead) S.shots.splice(i, 1);
    }
    /* particles */
    for (let i = S.parts.length - 1; i >= 0; i--) {
      const q = S.parts[i];
      q.life -= dt; if (q.life <= 0) { S.parts.splice(i, 1); continue; }
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      if (q.type === 'fire') { q.vx *= .94; q.vy *= .94; q.vz = q.vz * .94 + 3 * dt; }
      else if (q.type === 'smoke' || q.type === 'dust') { q.vx *= .97; q.vy *= .97; q.vz = q.vz * .97 + (q.type === 'smoke' ? 4 : 1) * dt; q.size += dt * (q.type === 'smoke' ? 1.6 : 1.2); }
      else if (q.type === 'water' || q.type === 'debris') { q.vz -= 40 * dt; if (q.z < SEA && q.type === 'water') q.life = 0; if (q.type === 'debris' && Math.random() < .5) addPart(q.x, q.y, q.z, 0, 0, 1, .8, 'smoke', 1); }
      else if (q.type === 'wake') { q.vx *= .96; q.vy *= .96; q.size += dt * 1.2; }
    }
    if (S.parts.length > 1400) S.parts.splice(0, S.parts.length - 1400);
    S.shake = Math.max(0, S.shake - dt * 1.5); S.flash = Math.max(0, S.flash - dt * 3); S.msgT -= dt;
    // waves
    if (S.enemies.length < Math.min(G.enemy.count + S.wave - 1, G.enemy.count + 4)) { spawnEnemy(); }
  }
  function kill(e) {
    const onW = G.enemy.kind === 'sea';
    explode(e.x, e.y, e.z + 1, true, onW);
    S.enemies.splice(S.enemies.indexOf(e), 1);
    S.kills++; S.score += 100 * S.wave;
    if (S.kills % 6 === 0) { S.wave++; S.msg = 'WAVE ' + S.wave; S.msgT = 2.5; }
    else { S.msg = (G.killWords || ['SPLASH ONE', 'TARGET DOWN', 'GOOD HIT', 'CONFIRMED'])[S.kills % 4]; S.msgT = 1.4; }
  }
  function damage(n, crash) {
    if (S.dead || AUTO || QS.has('god')) return;
    S.hp -= n; S.flash = 1; S.shake = Math.max(S.shake, .35); Snd.hit();
    if (S.hp <= 0) { S.hp = 0; S.dead = 2.5; explode(P.x, P.y, P.z, true, G.kind === 'sea' || G.kind === 'sub'); S.msg = crash ? 'CRASHED' : 'YOU WERE HIT'; S.msgT = 2.5; S.score = Math.max(0, S.score - 200); }
  }

  /* ---------- rendering: overhead ---------- */
  function renderTop() {
    const s = G.topScale * (REEL ? .8 : 1), cx = S.cam.x, cy = S.cam.y, t = S.t;
    const ox = (G.wind || [3, 1])[0] * t, oy = (G.wind || [3, 1])[1] * t;
    const st = (t * 5) | 0, mag = G.kind === 'air' ? .62 : .8;
    const shOff = G.kind === 'air' ? 26 : 30;
    const topClouds = G.topClouds;
    const sea = G.seaFx || 0, spk = (.006 + sea * .3) * Math.min(1, (s / .55) ** 2);
    let k = 0;
    for (let py = 0; py < B; py++) {
      const wy = cy + (py - HB) * s + N * 8, iy = (wy | 0) & M;
      const cwy = cy - oy + (py - HB) * s * mag + N * 8, ciy = (cwy | 0) & M;
      const swy = ((wy - oy - shOff) | 0) & M;
      for (let px = 0; px < B; px++, k++) {
        const wx = cx + (px - HB) * s + N * 8, ix = (wx | 0) & M, i = iy * N + ix;
        let c = C[i];
        if (WATER[i]) {
          const hh = hash3(ix, iy, st);
          if (hh < spk) c = 0xfff4f8fa;
          else if (sea && ((Math.sin(ix * .35 + iy * .12 + t * 2.2) + Math.sin(ix * .05 - iy * .3 - t * 1.3)) > 1.75 + bay(px, py) * .3)) c = (c & 0xff000000) | (((c >> 16 & 255) * 1.25 & 255) << 16) | (Math.min(255, (c >> 8 & 255) * 1.2) << 8) | Math.min(255, (c & 255) * 1.2);
        }
        buf[k] = c;
      }
    }
    lctx.putImageData(img, 0, 0);
    const P2S = (x, y) => [HB + wrapD(x - cx) / s, HB + wrapD(y - cy) / s];
    // tracks of shots, particles, enemies, player
    drawPartsTop(P2S, s, false);
    for (const e of S.enemies) drawSpriteTop(SPR.enemy, e.x, e.y, e.yaw, G.enemy.topSize, e.z - groundH(e.x, e.y), e.hit, P2S, G.enemy.kind === 'air');
    drawShotsTop(P2S);
    drawPartsTop(P2S, s, true);
    // cumulus puffs: shadows on the ground, clouds above (parallax)
    const cs = (G.topCloudScale || 1.6) / (s / .55);
    for (const c of G._puffs) {
      const im = topPuffs[c.k % topPuffs.length];
      const w = im.width * c.s * cs, h = im.height * c.s * cs;
      const [gx, gy] = P2S(c.x + ox + shOff, c.y + oy + shOff);
      if (gx > -w && gy > -h && gx < B + w && gy < B + h) lctx.drawImage(im._sh, gx - w / 2 | 0, gy - h / 2 | 0, w | 0, h | 0);
    }
    const drawClouds = () => { if (topClouds) for (const c of G._puffs) {
      const im = topPuffs[c.k % topPuffs.length];
      const w = im.width * c.s * cs / mag, h = im.height * c.s * cs / mag;
      const sx = HB + wrapD(c.x + ox - cx) / s / mag, sy = HB + wrapD(c.y + oy - cy) / s / mag;
      if (sx > -w && sy > -h && sx < B + w && sy < B + h) lctx.drawImage(im, sx - w / 2 | 0, sy - h / 2 | 0, w | 0, h | 0);
    } };
    if (G.kind === 'air') { drawClouds(); drawPlayerTop(P2S); } else { drawPlayerTop(P2S); drawClouds(); }
  }
  function drawPlayerTop(P2S) {
    if (S.dead) return;
    if (G.kind === 'air') drawTrailsTop(P2S);
    const alt = P.z - groundH(P.x, P.y);
    if (G.kind === 'sub' && P.dive) lctx.globalAlpha = .45;
    drawSpriteTop(SPR.top, P.x, P.y, P.yaw, G.topSize, alt, 0, P2S, G.kind === 'air' || G.kind === 'heli', P.roll + P.rollAnim);
    lctx.globalAlpha = 1;
    if (G.kind === 'heli') { const [sx, sy] = P2S(P.x, P.y); drawRotorTop(sx, sy, G.topSize * .62); }
    if (G.kind === 'air' && (S.input.boost || S.input.tboost || S.input.keys.ShiftLeft)) drawBurnerTop(P2S);
  }
  function drawSpriteTop(im, x, y, yaw, size, alt, hit, P2S, flies, roll = 0) {
    if (!im) return;
    const [sx, sy] = P2S(x, y);
    if (sx < -80 || sy < -80 || sx > B + 80 || sy > B + 80) return;
    const w = size, h = size * im.height / im.width;
    const sq = Math.max(.25, Math.abs(Math.cos(roll)));
    if (flies && alt > 1) { // ground shadow
      const sh = im._sh || (im._sh = silhouette(im, 'rgba(10,20,40,0.38)'));
      lctx.save(); lctx.translate(sx + alt * .35 + 4, sy + alt * .45 + 4); lctx.rotate(yaw + Math.PI / 2); lctx.scale(sq * .9, .9); lctx.drawImage(sh, -w / 2, -h / 2, w, h); lctx.restore();
    }
    lctx.save(); lctx.translate(sx | 0, sy | 0); lctx.rotate(yaw + Math.PI / 2); lctx.scale(sq, 1);
    if (im === SPR.top && G.topOutline) { const ol = im._ol || (im._ol = silhouette(im, G.topOutline)); for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) lctx.drawImage(ol, -w / 2 + ox, -h / 2 + oy, w, h); }
    lctx.drawImage(im, -w / 2, -h / 2, w, h);
    if (hit > 0) { lctx.globalAlpha = hit; lctx.drawImage(im._white || (im._white = silhouette(im, '#ffffff')), -w / 2, -h / 2, w, h); }
    lctx.restore();
  }
  function drawRotorTop(sx, sy, r) {
    lctx.save(); lctx.translate(sx, sy);
    lctx.fillStyle = 'rgba(30,30,30,0.18)'; lctx.beginPath(); lctx.arc(0, 0, r, 0, 7); lctx.fill();
    lctx.strokeStyle = 'rgba(25,25,25,0.75)'; lctx.lineWidth = 2;
    for (let k = 0; k < 4; k++) { const a = P.rotor + k * Math.PI / 2; lctx.beginPath(); lctx.moveTo(0, 0); lctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); lctx.stroke(); }
    lctx.restore();
  }
  function drawBurnerTop(P2S) {
    const [sx, sy] = P2S(P.x - Math.cos(P.yaw) * 7, P.y - Math.sin(P.yaw) * 7);
    lctx.save(); lctx.translate(sx, sy); lctx.rotate(P.yaw + Math.PI / 2);
    for (const sd of [-3, 3]) { lctx.fillStyle = '#ff8a2a'; lctx.fillRect(sd - 1.5, 0, 3, 8 + Math.random() * 4); lctx.fillStyle = '#ffe680'; lctx.fillRect(sd - .5, 0, 1.5, 5); }
    lctx.restore();
  }
  function drawTrailsTop(P2S) {
    lctx.strokeStyle = 'rgba(255,255,255,0.85)'; lctx.lineWidth = 1;
    for (const tr of S.trails) { lctx.beginPath(); tr.forEach((q, j) => { const [x, y] = P2S(q.x, q.y); j ? lctx.lineTo(x, y) : lctx.moveTo(x, y); }); lctx.stroke(); }
  }
  function drawShotsTop(P2S) {
    for (const s of S.shots) {
      const [x, y] = P2S(s.x, s.y);
      lctx.fillStyle = s.mine ? (G.weapon.color || '#fff27a') : (G.enemy.shotColor || '#ff5a3a');
      const sz = s.type === 'shell' || s.type === 'torpedo' ? 3 : 2;
      lctx.fillRect(x - sz / 2 | 0, y - sz / 2 | 0, sz, sz);
      if (s.type !== 'torpedo') { lctx.globalAlpha = .5; lctx.fillRect(x - s.vx * .01 | 0, y - s.vy * .01 | 0, sz, sz); lctx.globalAlpha = 1; }
    }
  }
  function partColor(q) {
    const u = 1 - q.life / q.max;
    if (q.type === 'fire') { const c = FIRE[Math.min(5, u * 6 | 0)]; return `rgb(${c[0]},${c[1]},${c[2]})`; }
    if (q.type === 'smoke') { const g = 60 + u * 70 | 0; return `rgba(${g},${g},${g + 4},${.85 - u * .6})`; }
    if (q.type === 'dust') return G.dust ? G.dust.replace('A', (.7 - u * .6).toFixed(2)) : `rgba(200,180,140,${.7 - u * .6})`;
    if (q.type === 'water' || q.type === 'wake') return `rgba(240,248,255,${q.type === 'wake' ? .85 - u * .8 : .95})`;
    return '#2a2a2a';
  }
  function drawPartsTop(P2S, s, high) {
    for (const q of S.parts) {
      if ((q.type === 'smoke' || q.type === 'fire') !== high && q.type !== 'debris') continue;
      const [x, y] = P2S(q.x, q.y); const r = Math.max(1, q.size / s * .35) | 0;
      lctx.fillStyle = partColor(q); lctx.fillRect(x - r | 0, y - r | 0, r * 2 || 1, r * 2 || 1);
    }
  }

  /* ---------- rendering: voxel space ---------- */
  function renderVoxel(cam) {
    const cf = Math.cos(cam.yaw), sf = Math.sin(cam.yaw), hz = cam.horizon, t = S.t, st = (t * 5) | 0;
    const far = G.far || 800, fogStart = far * (G.fogStart || .35);
    ybuf.fill(B);
    zbuf.fill(1e9);
    const fr = fogC[0], fg = fogC[1], fb = fogC[2];
    const ox = (G.wind || [3, 1])[0] * t, oy = (G.wind || [3, 1])[1] * t, shOff = 30;
    const sea = G.seaFx || 0, camz = cam.z;
    let z = 1, dz = .35, step = 0;
    while (z < far) {
      const inv = FOCAL / z;
      let px = cam.x + cf * z + sf * HB * z / FOCAL + N * 8, py = cam.y + sf * z - cf * HB * z / FOCAL + N * 8;
      const dpx = -sf * z / FOCAL, dpy = cf * z / FOCAL;
      let fogT = clamp((z - fogStart) / (far - fogStart), 0, 1); fogT = fogT * fogT;
      for (let i = 0; i < B; i++, px += dpx, py += dpy) {
        const ix = (px | 0) & M, iy = (py | 0) & M, idx = iy * N + ix;
        const w = WATER[idx], h = w ? SEA : H[idx];
        const sy = (hz + (camz - h) * inv) | 0;
        const yb = ybuf[i];
        if (sy >= yb) continue;
        let c = C[idx];
        if (w && z < 300) {
          if (hash3(ix, iy, st) < (REEL ? .004 + sea * .25 : .01 + sea * .5)) c = 0xfff4f8fa;
          else if (sea && Math.sin(ix * .35 + iy * .12 + t * 2.2) + Math.sin(ix * .05 - iy * .3 - t * 1.3) > 1.7) c = (c & 0xff000000) | (Math.min(255, (c >> 16 & 255) * 1.25) << 16) | (Math.min(255, (c >> 8 & 255) * 1.2) << 8) | Math.min(255, (c & 255) * 1.2);
        }
        if (CS[(((py - oy - shOff) | 0) & M) * N + (((px - ox - shOff) | 0) & M)]) c = ((c & 0xfefefe) >> 1 & 0x7f7f7f) + ((c & 0xfcfcfc) >> 2 & 0x3f3f3f) | 0xff000000;
        let r = c & 255, g = c >> 8 & 255, b = c >> 16 & 255;
        if (fogT > 0) {
          const f = Math.floor(fogT * 8 + BAYER[(i & 3) + (step & 3) * 4]) / 8;
          r += (fr - r) * f; g += (fg - g) * f; b += (fb - b) * f;
        }
        const col = (0xff000000 | b << 16 | g << 8 | r) >>> 0;
        const y0 = sy < 0 ? 0 : sy;
        for (let y = y0; y < yb; y++) { buf[y * B + i] = col; zbuf[y * B + i] = z; }
        ybuf[i] = y0;
      }
      z += dz; dz = .35 + z * .011; step++;
    }
    // sky
    const aur = G.aurora;
    for (let i = 0; i < B; i++) {
      const yb = ybuf[i];
      const ab = aur ? hz - B * .25 + Math.sin(i * .021 + t * .4) * 26 + Math.sin(i * .007 - t * .2) * 30 : 0;
      for (let y = 0; y < yb; y++) {
        const yy = clamp(y - hz | 0, -SKY_OFF, SKY_OFF - 1);
        let c = skyLUT[(yy + SKY_OFF) * 4 + (i & 3)];
        if (aur) {
          const d = (y - ab);
          if (d > -6 && d < 46 && bay(i, y) < (1 - Math.abs(d - 12) / 34) * .85) c = d < 4 ? 0xffd8ffb2 : d < 18 ? 0xffa0f070 : 0xff8a6e5a;
        }
        if (G.stars && y < hz - 60 && hash3(i, y, 1) < .0025) c = 0xffffffff;
        buf[y * B + i] = c;
      }
    }
    lctx.putImageData(img, 0, 0);
  }
  function project(cam, x, y, z) {
    const dx = wrapD(x - cam.x), dy = wrapD(y - cam.y);
    const cf = Math.cos(cam.yaw), sf = Math.sin(cam.yaw);
    const fz = dx * cf + dy * sf; if (fz < 1.5) return null;
    const xr = -dx * sf + dy * cf;
    return { x: HB + xr / fz * FOCAL, y: cam.horizon + (cam.z - z) / fz * FOCAL, z: fz, s: FOCAL / fz };
  }
  function occluded(p) {
    const x = p.x | 0, y = (p.y | 0) - 1;
    if (x < 0 || y < 0 || x >= B || y >= B) return false;
    return zbuf[y * B + x] < p.z - 4;
  }
  // sprite-stacked top-down sprite seen from the 3D camera
  function drawStacked(cam, im, x, y, z, yaw, size, hit, layers = 5) {
    if (!im) return;
    const p = project(cam, x, y, z); if (!p || p.z > (G.far || 800) * .8 || p.z < 10) return;
    if (occluded(p)) return;
    const elev = clamp(Math.atan2(cam.z - z, p.z), .12, 1.5), sq = Math.sin(elev);
    const w = size * p.s, h = w * im.height / im.width;
    if (w < 1.5) { lctx.fillStyle = '#222'; lctx.fillRect(p.x - 1, p.y - 1, 2, 2); return; }
    const dark = im._dk || (im._dk = shadeCopy(im, .55));
    const lift = Math.max(1, w * .07);
    lctx.save(); lctx.translate(p.x, p.y);
    for (let k = 0; k < layers; k++) {
      lctx.save(); lctx.translate(0, -k * lift / layers * 2.2); lctx.scale(1, sq); lctx.rotate(yaw - cam.yaw);
      lctx.drawImage(k < layers - 1 ? dark : im, -w / 2, -h / 2, w, h);
      if (hit > 0 && k === layers - 1) { lctx.globalAlpha = hit; lctx.drawImage(im._white || (im._white = silhouette(im, '#ffffff')), -w / 2, -h / 2, w, h); }
      lctx.restore();
    }
    lctx.restore();
  }
  function drawWorld3D(cam, showPlayer) {
    // clouds (far to near)
    const ox = (G.wind || [3, 1])[0] * S.t, oy = (G.wind || [3, 1])[1] * S.t;
    const list = [];
    for (const c of G._puffs) {
      const p = project(cam, c.x + ox, c.y + oy, c.z); if (!p || p.z > (G.far || 800) * .9) continue;
      list.push({ p, c, d: p.z });
    }
    const ents = [];
    for (const e of S.enemies) ents.push({ d: Math.hypot(wrapD(e.x - cam.x), wrapD(e.y - cam.y)), e });
    for (const q of S.parts) { const p = project(cam, q.x, q.y, q.z); if (p && p.z > 7) ents.push({ d: p.z, q, p }); }
    for (const s of S.shots) { const p = project(cam, s.x, s.y, s.z); if (p) ents.push({ d: p.z, s, p }); }
    list.sort((a, b) => b.d - a.d);
    ents.sort((a, b) => b.d - a.d);
    const far = G.far || 800;
    for (const it of ents) {
      if (it.e) {
        const e = it.e;
        if (G.enemy.kind === 'air') {
          const sh = project(cam, e.x, e.y, groundH(e.x, e.y));
          if (sh && !occluded(sh)) { lctx.fillStyle = 'rgba(10,20,40,.3)'; const w = G.enemy.size * sh.s; lctx.fillRect(sh.x - w / 2, sh.y - w * .08, w, w * .16); }
        }
        drawStacked(cam, SPR.enemy, e.x, e.y, e.z, e.yaw, G.enemy.size, e.hit, G.enemy.layers || 5);
        // target marker
        const p = project(cam, e.x, e.y, e.z + G.enemy.size * .6);
        if (p && p.z < far * .8) { lctx.strokeStyle = e.hit > 0 ? '#fff' : (G.markColor || '#ff4a3a'); lctx.lineWidth = 1; const r = Math.max(5, G.enemy.size * p.s * .7); lctx.strokeRect(p.x - r | 0, p.y - r | 0, r * 2 | 0, r * 2 | 0); }
      } else if (it.q) {
        const q = it.q, p = it.p; if (occluded(p)) continue;
        const r = Math.min(q.type === 'wake' ? 7 : 14, Math.max(1, q.size * p.s * .5));
        lctx.fillStyle = partColor(q);
        if (q.type === 'wake') lctx.fillRect(p.x - r | 0, p.y - r * .3 | 0, r * 2 | 0 || 1, Math.max(1, r * .6 | 0));
        else lctx.fillRect(p.x - r | 0, p.y - r | 0, r * 2 | 0 || 1, r * 2 | 0 || 1);
      } else if (it.s) {
        const s = it.s, p = it.p; if (occluded(p)) continue;
        const p2 = project(cam, s.x - s.vx * .03, s.y - s.vy * .03, s.z - s.vz * .03);
        lctx.strokeStyle = s.mine ? (G.weapon.color || '#fff27a') : (G.enemy.shotColor || '#ff5a3a');
        lctx.lineWidth = Math.max(1, Math.min(4, (s.type === 'shell' ? 1.2 : .6) * p.s));
        lctx.beginPath(); lctx.moveTo(p.x, p.y); lctx.lineTo(p2 ? p2.x : p.x, p2 ? p2.y : p.y + 1); lctx.stroke();
      }
    }
    // contrails
    if (G.kind === 'air' && showPlayer !== 'none') {
      lctx.strokeStyle = 'rgba(255,255,255,.9)'; lctx.lineWidth = 1;
      for (const tr of S.trails) {
        lctx.beginPath(); let st = false;
        for (let j = 0; j < tr.length; j++) { const p = project(cam, tr[j].x, tr[j].y, tr[j].z); if (!p) { st = false; continue; } if (st) lctx.lineTo(p.x, p.y); else { lctx.moveTo(p.x, p.y); st = true; } }
        lctx.stroke();
      }
    }
    for (const it of list) {
      const { p, c } = it, im = puffImgs[c.k];
      const w = im.width * c.s * p.s * .32, h = im.height * c.s * p.s * .32;
      if (w > B * 3) continue;
      lctx.globalAlpha = clamp((far * .9 - p.z) / (far * .25), 0, 1) * (p.z < 25 ? p.z / 25 : 1);
      lctx.drawImage(im, p.x - w / 2 | 0, p.y - h * .6 | 0, w | 0, h | 0);
    }
    lctx.globalAlpha = 1;
  }

  /* ---------- camera ---------- */
  function updateCam(dt) {
    const c = S.cam, v = S.view;
    if (v === 0) {
      const lead = G.kind === 'air' ? 30 : 10;
      const tx = P.x + Math.cos(P.yaw) * lead, ty = P.y + Math.sin(P.yaw) * lead;
      c.x = wrapP(c.x + wrapD(tx - c.x) * Math.min(1, dt * 3)); c.y = wrapP(c.y + wrapD(ty - c.y) * Math.min(1, dt * 3));
      return;
    }
    const dist = v === 1 ? G.chase[0] : 0, up = v === 1 ? G.chase[1] : G.eye || 1.5;
    c.yaw += angD(c.yaw, P.yaw) * Math.min(1, dt * (v === 1 ? 4 : 30));
    const pit = (G.kind === 'air' ? P.pitch : P.pitch * .6);
    c.x = wrapP(P.x - Math.cos(c.yaw) * dist); c.y = wrapP(P.y - Math.sin(c.yaw) * dist);
    let cz = P.z + up - (v === 1 ? Math.sin(pit) * dist : 0);
    if (G.kind === 'sub' && v === 2) cz = SEA + 2.5 + Math.sin(S.t * 1.3) * .3;
    c.z = Math.max(cz, groundH(c.x, c.y) + 2);
    if (v === 1) c.horizon = HB + Math.tan(clamp(pit, -1.2, 1.2)) * FOCAL - ((G.chaseTilt || .22) * (REEL ? .75 : 1) + (REEL ? .3 : 0)) * FOCAL;
    else {
      const W = G.cockpit.window, wy = (W[1] + W[3] * (G.cockpit.hy || .6)) * CK.k + CK.oy;
      c.horizon = HB + Math.tan(clamp(G.kind === 'air' ? P.pitch : pit, -1.2, 1.2)) * FOCAL + (wy - VH / 2) / SC;
    }
    const rr = P.roll + P.rollAnim;
    c.roll = v === 1 ? rr * (G.kind === 'air' ? .4 : .5) : rr;
  }

  /* cockpit art is 800x800; in the reel it is scaled to the full height and centre-cropped */
  const CK = REEL ? { k: VH / 800, ox: (VW - VH) / 2, oy: 0 } : { k: 1, ox: 0, oy: 0 };
  /* ---------- HUD ---------- */
  const FONT = '"Silkscreen", monospace';
  function txt(s, x, y, size, col, align = 'left', base = 'alphabetic') { ctx.font = `${size}px ${FONT}`; ctx.textAlign = align; ctx.textBaseline = base; ctx.fillStyle = col; ctx.fillText(s, x, y); }
  function drawHUD() {
    const v = S.view;
    if (REEL) { if (v === 2) { ctx.save(); ctx.setTransform(CK.k, 0, 0, CK.k, CK.ox, CK.oy); drawCockpitHUD(); ctx.restore(); } return; }
    // hint bar
    const TH = ['PUSH THE STICK THE WAY TO GO', 'STICK LEFT AND RIGHT TO TURN' + (G.kind === 'air' || G.kind === 'heli' ? ' · PULL BACK TO CLIMB' : ''), 'STICK TO AIM' + (G.kind === 'air' || G.kind === 'heli' ? ' · PULL BACK TO CLIMB' : '')];
    const hint = TOUCH ? (S.t - (S.hintT || 0) < 5 ? TH[v] : '') : G.hints[v];
    if (!hint) { if (v === 2) return drawCockpitHUD(); }
    if (hint) {
    ctx.font = `11px ${FONT}`;
    const w = ctx.measureText(hint).width + 22, hy = v === 2 ? 10 : VIEW - 30;
    ctx.fillStyle = 'rgba(12,16,26,.78)'; ctx.fillRect(VIEW / 2 - w / 2 | 0, hy, w | 0, 20);
    ctx.strokeStyle = 'rgba(255,255,255,.15)'; ctx.strokeRect((VIEW / 2 - w / 2 | 0) + .5, hy + .5, (w | 0) - 1, 19);
    txt(hint, VIEW / 2, hy + 14, 11, '#dfe7f2', 'center');
    }
    if (v === 2) return drawCockpitHUD();
    // title, score, hp
    const y0 = 18;
    ctx.fillStyle = 'rgba(12,16,26,.72)'; ctx.fillRect(14, y0, 196, 58);
    txt(G.title, 24, y0 + 18, 14, G.accent || '#ff6a3a');
    txt('SCORE ' + String(S.score).padStart(6, '0'), 24, y0 + 34, 11, '#f2f5fa');
    txt('WAVE ' + S.wave, 150, y0 + 34, 11, '#9fb0c8');
    ctx.fillStyle = '#2a3242'; ctx.fillRect(24, y0 + 42, 176, 7);
    ctx.fillStyle = S.hp > 35 ? '#5ee07a' : '#ff5040'; ctx.fillRect(24, y0 + 42, 176 * S.hp / 100 | 0, 7);
    drawRadar(VIEW - 78, 78, 56);
    if (S.view === 1) drawOffscreenArrows();
    if (S.msgT > 0) { const a = Math.min(1, S.msgT * 2); ctx.globalAlpha = a; txt(S.msg, VIEW / 2, 150, 26, '#fff', 'center'); ctx.globalAlpha = 1; }
  }
  function drawRadar(cx, cy, r) {
    ctx.save();
    ctx.fillStyle = 'rgba(8,18,14,.78)'; ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.fill();
    ctx.strokeStyle = 'rgba(120,255,160,.35)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(cx, cy, r * .5, 0, 7); ctx.stroke(); ctx.beginPath(); ctx.arc(cx, cy, r - .5, 0, 7); ctx.stroke();
    const sw = S.t * 2.2;
    ctx.strokeStyle = 'rgba(120,255,160,.55)'; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(sw) * r, cy + Math.sin(sw) * r); ctx.stroke();
    const rot = S.view === 0 ? 0 : -P.yaw - Math.PI / 2;
    for (const e of S.enemies) {
      let dx = wrapD(e.x - P.x), dy = wrapD(e.y - P.y); const d = Math.hypot(dx, dy) / 400 * r; if (d > r - 3) continue;
      const a = Math.atan2(dy, dx) + rot;
      ctx.fillStyle = '#ff5a4a'; ctx.fillRect(cx + Math.cos(a) * d - 2 | 0, cy + Math.sin(a) * d - 2 | 0, 4, 4);
    }
    ctx.fillStyle = '#8affb0'; ctx.fillRect(cx - 2, cy - 2, 4, 4);
    if (S.view === 0) { ctx.strokeStyle = '#8affb0'; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(P.yaw) * 9, cy + Math.sin(P.yaw) * 9); ctx.stroke(); }
    ctx.restore();
  }
  function drawOffscreenArrows() {
    let best = null, bd = 1e9;
    for (const e of S.enemies) { const d = Math.hypot(wrapD(e.x - P.x), wrapD(e.y - P.y)); if (d < bd) { bd = d; best = e; } }
    if (!best) return;
    const a = angD(P.yaw, Math.atan2(wrapD(best.y - P.y), wrapD(best.x - P.x)));
    if (Math.abs(a) < .5) return;
    const sx = VIEW / 2 + Math.sin(a) * 300, sy = VIEW / 2 - Math.cos(a) * 300 * .8;
    ctx.save(); ctx.translate(sx, sy); ctx.rotate(a); ctx.fillStyle = G.markColor || '#ff4a3a';
    ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(9, 6); ctx.lineTo(-9, 6); ctx.fill(); ctx.restore();
    txt(Math.round(bd) + 'M', sx, sy + 22, 10, '#fff', 'center');
  }
  function drawCockpitHUD() {
    const ck = G.cockpit, W = ck.window; // [x,y,w,h] in 800 space
    const hc = ck.hud || '#7dff9a';
    ctx.save();
    ctx.beginPath(); ctx.rect(W[0], W[1], W[2], W[3]); ctx.clip();
    ctx.strokeStyle = hc; ctx.fillStyle = hc; ctx.lineWidth = 2; ctx.globalAlpha = .9;
    const cx = W[0] + W[2] / 2, cy = W[1] + W[3] / 2;
    const style = ck.style || 'jet';
    if (style === 'scope') {
      // periscope reticle
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(cx - 300, cy); ctx.lineTo(cx - 24, cy); ctx.moveTo(cx + 24, cy); ctx.lineTo(cx + 300, cy); ctx.moveTo(cx, cy - 300); ctx.lineTo(cx, cy - 24); ctx.moveTo(cx, cy + 24); ctx.lineTo(cx, cy + 300); ctx.stroke();
      for (let k = -8; k <= 8; k++) if (k) { ctx.beginPath(); ctx.moveTo(cx + k * 30, cy - (k % 2 ? 4 : 8)); ctx.lineTo(cx + k * 30, cy + (k % 2 ? 4 : 8)); ctx.stroke(); }
      txt('BRG ' + String(Math.round(((P.yaw + Math.PI / 2) * 180 / Math.PI + 720) % 360)).padStart(3, '0'), cx, cy - 60, 14, hc, 'center');
      const t = nearest(); if (t) txt('RNG ' + Math.round(t.d) + 'M', cx, cy + 74, 14, hc, 'center');
      txt(P.dive ? 'PERISCOPE DEPTH' : 'SURFACED', cx, cy + 96, 11, hc, 'center');
    } else {
      // heading tape
      const hdg = ((P.yaw + Math.PI / 2) * 180 / Math.PI + 720) % 360;
      const ty = W[1] + 30;
      for (let d = -40; d <= 40; d += 5) {
        const v = Math.round(hdg / 5) * 5 + d, x = cx + (v - hdg) * 5;
        ctx.fillRect(x | 0, ty, 2, v % 10 ? 6 : 11);
        if (v % 20 === 0) txt(String((v + 360) % 360).padStart(3, '0'), x, ty - 6, 11, hc, 'center');
      }
      txt(String(Math.round(hdg)).padStart(3, '0'), cx, ty + 30, 13, hc, 'center');
      // pitch ladder (rotated with roll)
      if (style !== 'tank' && style !== 'ship') {
        ctx.save(); ctx.translate(cx, cy); ctx.rotate(-(P.roll + P.rollAnim));
        const ppd = 8;
        for (let a = -60; a <= 60; a += 10) {
          const y = (P.pitch * 180 / Math.PI - a) * ppd; if (Math.abs(y) > W[3] * .4) continue;
          ctx.globalAlpha = .8;
          if (a === 0) { ctx.fillRect(-170, y, 120, 2); ctx.fillRect(50, y, 120, 2); }
          else { const dsh = a < 0; for (let s = 0; s < 4; s++) { if (dsh && s % 2) continue; ctx.fillRect(-110 + s * 15, y, 12, 2); ctx.fillRect(50 + s * 15, y, 12, 2); } txt(String(Math.abs(a)), -126, y + 4, 10, hc, 'center'); txt(String(Math.abs(a)), 126, y + 4, 10, hc, 'center'); }
        }
        ctx.restore();
      }
      // boresight
      ctx.globalAlpha = 1;
      ctx.beginPath(); ctx.arc(cx, cy, 7, 0, 7); ctx.stroke();
      ctx.fillRect(cx - 22, cy, 12, 2); ctx.fillRect(cx + 10, cy, 12, 2); ctx.fillRect(cx, cy - 16, 2, 9);
      // speed / alt
      const spd = Math.round(Math.abs(P.speed) * (ck.speedMul || 5)), alt = Math.round((P.z - (style === 'tank' ? 0 : SEA)) * (ck.altMul || 100));
      ctx.strokeRect(W[0] + 70, cy - 12, 64, 24); txt(String(spd), W[0] + 102, cy + 6, 14, hc, 'center');
      ctx.strokeRect(W[0] + W[2] - 140, cy - 12, 70, 24); txt(String(alt), W[0] + W[2] - 105, cy + 6, 14, hc, 'center');
      txt(ck.spdLabel || 'KTS', W[0] + 102, cy - 18, 10, hc, 'center'); txt(ck.altLabel || 'ALT', W[0] + W[2] - 105, cy - 18, 10, hc, 'center');
      // target box
      const t = nearest();
      if (t) txt('TGT ' + Math.round(t.d) + 'M', cx, W[1] + W[3] - 20, 12, hc, 'center');
    }
    ctx.restore();
    // gun pipper / target boxes are drawn in world; message
    if (S.msgT > 0 && !REEL) { ctx.globalAlpha = Math.min(1, S.msgT * 2); txt(S.msg, VIEW / 2, W[1] + W[3] * .3, 22, '#fff', 'center'); ctx.globalAlpha = 1; }
  }
  function nearest() { let b = null, bd = 1e9; for (const e of S.enemies) { const d = Math.hypot(wrapD(e.x - P.x), wrapD(e.y - P.y)); if (d < bd) { bd = d; b = e; } } return b ? { e: b, d: bd } : null; }
  function drawCockpitInstruments() {
    const ck = G.cockpit;
    for (const ins of ck.instruments || []) {
      ctx.save();
      if (ins.type === 'adi') {
        const [x, y, r] = ins.at;
        ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.clip();
        ctx.translate(x, y); ctx.rotate(-(P.roll + P.rollAnim));
        const off = clamp(P.pitch * r * 1.6, -r, r);
        ctx.fillStyle = '#3d8ee0'; ctx.fillRect(-r * 2, -r * 2, r * 4, r * 2 + off);
        ctx.fillStyle = '#8a5a2c'; ctx.fillRect(-r * 2, off, r * 4, r * 2);
        ctx.fillStyle = '#fff'; ctx.fillRect(-r * 2, off - 1, r * 4, 2);
        for (let k = -2; k <= 2; k++) if (k) ctx.fillRect(-r * .25, off - k * r * .25, r * .5, 1.5);
        ctx.rotate(P.roll + P.rollAnim); ctx.translate(-x, -y);
        ctx.fillStyle = '#ffb02e'; ctx.fillRect(x - r * .55, y - 1.5, r * .4, 3); ctx.fillRect(x + r * .15, y - 1.5, r * .4, 3); ctx.fillRect(x - 2, y - 2, 4, 4);
      } else if (ins.type === 'radar') {
        const [x, y, w, h] = ins.at, cx = x + w / 2, cy = y + h / 2, r = Math.min(w, h) / 2 - 3;
        ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
        ctx.fillStyle = '#061a0e'; ctx.fillRect(x, y, w, h);
        ctx.strokeStyle = 'rgba(90,255,140,.35)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(cx, cy, r, 0, 7); ctx.stroke(); ctx.beginPath(); ctx.arc(cx, cy, r / 2, 0, 7); ctx.stroke();
        const sw = S.t * 2.5; ctx.strokeStyle = 'rgba(120,255,160,.8)'; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(sw) * r, cy + Math.sin(sw) * r); ctx.stroke();
        for (const e of S.enemies) { const dx = wrapD(e.x - P.x), dy = wrapD(e.y - P.y), d = Math.hypot(dx, dy) / 400 * r; if (d > r) continue; const a = Math.atan2(dy, dx) - P.yaw - Math.PI / 2; ctx.fillStyle = '#7dff9a'; ctx.fillRect(cx + Math.cos(a) * d - 2, cy + Math.sin(a) * d - 2, 4, 4); }
        ctx.fillStyle = '#7dff9a'; ctx.fillRect(cx - 1, cy - 1, 3, 3);
      } else if (ins.type === 'data') {
        const [x, y, w, h] = ins.at;
        ctx.fillStyle = '#061a0e'; ctx.fillRect(x, y, w, h);
        const lines = [String(Math.round(Math.abs(P.speed) * (G.cockpit.speedMul || 5))), String(Math.round((P.z - SEA) * (G.cockpit.altMul || 100))), 'HP ' + Math.max(0, S.hp | 0), 'K ' + S.kills];
        lines.forEach((s, j) => txt(s, x + w / 2, y + 16 + j * (h - 10) / 4, Math.min(14, h / 5), '#7dff9a', 'center'));
      } else if (ins.type === 'needle') {
        const [x, y, r] = ins.at, v = ins.v === 'speed' ? Math.abs(P.speed) / (G.speed * 1.7) : ins.v === 'hp' ? S.hp / 100 : (S.t * .3) % 1;
        const a = -Math.PI * 1.25 + v * Math.PI * 1.5;
        ctx.strokeStyle = '#ff5a3a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); ctx.stroke();
      }
      ctx.restore();
    }
  }

  /* ---------- frame ---------- */
  let last = performance.now();
  const mos = canvas(8, 8), mctx = mos.getContext('2d');
  function tick(dt) { update(dt); updateCam(dt); S.swT = Math.max(0, (S.swT || 0) - dt); window.__pwT = S.t; }
  function render() {
    const v = S.view;
    if (v === 0) renderTop();
    else {
      renderVoxel(S.cam);
      drawWorld3D(S.cam, v === 1 ? 'chase' : 'none');
    }
    // blit low -> main (with roll for 3D views)
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, VW, VH);
    const sh = S.shake * 10;
    ctx.save();
    ctx.translate(VW / 2 + (Math.random() - .5) * sh, VH / 2 + (Math.random() - .5) * sh);
    if (v !== 0) ctx.rotate(-S.cam.roll);
    ctx.scale(SC, SC); ctx.drawImage(low, -HB, -HB);
    ctx.restore();
    if (v === 1 && !S.dead) drawChaseVehicle();
    if (v === 2) {
      ctx.save(); ctx.setTransform(CK.k, 0, 0, CK.k, CK.ox, CK.oy);
      if (SPR.cockpit) {
        const bob = G.kind === 'ground' ? Math.sin(S.t * 9) * Math.min(1, Math.abs(P.speed) / G.speed) * 1.5 : 0;
        ctx.drawImage(SPR.cockpit, 0, bob, 800, 800);
      }
      drawCockpitInstruments();
      ctx.restore();
    }
    if (S.flash > 0) { ctx.fillStyle = `rgba(255,60,40,${S.flash * .25})`; ctx.fillRect(0, 0, VW, VH); }
    if (S.dead > 0) { ctx.fillStyle = `rgba(0,0,0,${.35})`; ctx.fillRect(0, 0, VW, VH); }
    // perspective switch: pixel mosaic that resolves
    if (S.swT > 0) {
      const u = S.swT / .3, f = Math.max(1, Math.round(4 + u * u * 60));
      const w = Math.ceil(VW / f), h = Math.ceil(VH / f);
      mos.width = w; mos.height = h; mctx.imageSmoothingEnabled = true; mctx.drawImage(cv, 0, 0, w, h);
      ctx.imageSmoothingEnabled = false; ctx.drawImage(mos, 0, 0, w, h, 0, 0, w * f, h * f);
      if (u > .7) { ctx.fillStyle = `rgba(255,255,255,${(u - .7) * 1.6})`; ctx.fillRect(0, 0, VW, VH); }
    }
    drawHUD();
  }
  function frame(now) {
    const dt = Math.min(1 / 30, (now - last) / 1000); last = now; const f0 = performance.now();
    tick(dt); render();
    S.ms = (S.ms || 0) * .9 + (performance.now() - f0) * .1;
    requestAnimationFrame(frame);
  }
  // capture API: the reel recorder drives the clock
  window.PW = Object.assign(window.PW || {}, {
    step(n = 1, dt = 1 / 30) { for (let i = 0; i < n; i++) tick(dt); render(); },
    view: setView, state: S, sfx: Snd.log, G,
    teleportEnemyAhead(dist = 70, side = 0) {
      const e = S.enemies[0]; if (!e) return;
      e.x = wrapP(P.x + Math.cos(P.yaw) * dist - Math.sin(P.yaw) * side); e.y = wrapP(P.y + Math.sin(P.yaw) * dist + Math.cos(P.yaw) * side);
      e.z = G.enemy.kind === 'air' ? P.z + 4 : groundH(e.x, e.y) + (G.enemy.lift || 0); e.tx = e.x; e.ty = e.y; e.yaw = P.yaw + 2.6;
    },
    groundH, isWater,
  });
  function drawChaseVehicle() {
    const im = SPR.back; if (!im) return;
    const p = project(S.cam, P.x, P.y, P.z + (G.backLift || 0));
    if (!p) return;
    // map buffer coords to screen (account for camera roll)
    const rx = (p.x - HB) * SC, ry = (p.y - HB) * SC, cr = Math.cos(-S.cam.roll), sr = Math.sin(-S.cam.roll);
    const sx = VW / 2 + rx * cr - ry * sr, sy = VH / 2 + rx * sr + ry * cr;
    const w = G.backSize * SC, h = w * im.height / im.width;
    const rel = (P.roll + P.rollAnim) - S.cam.roll;
    ctx.save(); ctx.translate(sx | 0, sy | 0); ctx.rotate(rel);
    const sq = G.kind === 'air' ? Math.max(.3, Math.abs(Math.cos(P.rollAnim))) : 1;
    ctx.scale(1, sq * (1 - P.pitch * .15));
    ctx.translate(0, -P.recoil * 3);
    if (G.kind === 'sub' && P.dive) ctx.globalAlpha = .5;
    ctx.drawImage(im, -w / 2, -h * (G.backAnchor || .5), w, h);
    ctx.globalAlpha = 1;
    // afterburner / exhaust
    if (G.kind === 'air') {
      const bst = S.input.boost || S.input.tboost || S.input.keys.ShiftLeft;
      for (const ex of G.exhaust || [[-.12, .2], [.12, .2]]) {
        const x = ex[0] * w, y = ex[1] * h, L = ((bst ? 60 : 18) + Math.random() * (bst ? 26 : 6)) * SC / 2;
        for (let k = 0; k < 4; k++) {
          ctx.fillStyle = ['#ffe9a0', '#ffc24a', '#ff8a2a', '#e04a1e'][k];
          const ww = ((bst ? 9 : 6) - k * 1.4) * SC / 2; ctx.globalAlpha = 1 - k * .18;
          ctx.fillRect(x - ww / 2 | 0, y + k * L * .2 | 0, ww | 0, L * (1 - k * .15) | 0);
        }
      }
      ctx.globalAlpha = 1;
    }
    if (G.kind === 'heli') { // rotor disc
      const ry2 = -h * (G.rotorY || .42), rw = w * 1.35;
      ctx.fillStyle = 'rgba(20,24,20,.22)'; ctx.fillRect(-rw / 2, ry2 - 3, rw, 6);
      ctx.fillStyle = 'rgba(20,24,20,.85)';
      for (let k = 0; k < 2; k++) { const a = Math.cos(P.rotor + k * Math.PI / 2); ctx.fillRect(-Math.abs(a) * rw / 2 * Math.sign(a || 1), ry2 - 2, Math.abs(a) * rw, 3); }
    }
    if (G.kind === 'ground' && P.recoil > .6) { ctx.fillStyle = '#ffe680'; ctx.fillRect(-6, -h * .55 - 18, 12, 12); }
    ctx.restore();
  }

  // pre-warm camera
  S.cam.x = P.x; S.cam.y = P.y; S.cam.yaw = P.yaw;
  loadAll.then(() => {
    document.fonts && document.fonts.load('12px Silkscreen');
    window.PW_READY = true;
    if (!CAPTURE) requestAnimationFrame(t => { last = t; frame(t); });
  });
}

window.PW = Object.assign(window.PW || {}, { start, N, makeNoise, hex, clamp, lerp, bay, REEL });
})();
