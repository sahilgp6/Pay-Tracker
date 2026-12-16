/* Delay mode: shared bits for the two puzzle games (Holding Pattern and Cargo Hold).
   Same handheld deck as the flying games (pw.css): analog stick left, FIRE and BOOST right, a third key above BOOST,
   the shoulder key top right, GAMES and MUTE along the bottom. Keys keep their finger, the stick reads as a d-pad here.
   Keyboard: arrows or WASD, Space/Enter = FIRE, Shift/X = BOOST, Z = third key, P/Esc = shoulder key. */
(function () {
'use strict';
const TOUCH = (window.matchMedia && matchMedia('(pointer: coarse)').matches) || 'ontouchstart' in window;
const MUTE_KEY = 'pw.mute';

// ---------- sound: short square-wave blips, muted with the same switch as the other games ----------
const Snd = {
  ac: null, master: null,
  muted: (() => { try { return localStorage.getItem(MUTE_KEY) === '1'; } catch (e) { return false; } })(),
  setMuted(m) { this.muted = !!m; try { localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0'); } catch (e) {} if (this.master) this.master.gain.value = this.muted ? 0 : .35; },
  init() {
    if (this.ac) { if (this.ac.state !== 'running') this.ac.resume().catch(() => {}); return; }
    try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch (e) {}
    try { this.ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; }
    if (this.ac.state !== 'running') this.ac.resume().catch(() => {});
    this.master = this.ac.createGain(); this.master.gain.value = this.muted ? 0 : .35; this.master.connect(this.ac.destination);
  },
  tone(f, dur = .06, type = 'square', vol = .25, slide = 0, at = 0) {
    if (!this.ac) return;
    const t = this.ac.currentTime + at, o = this.ac.createOscillator(), g = this.ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f * slide), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + .02);
  },
  tune(notes, step = .07, type = 'square', vol = .2) { notes.forEach((f, i) => f && this.tone(f, step * 1.4, type, vol, 0, i * step)); },
};
document.addEventListener('visibilitychange', () => { if (!document.hidden && Snd.ac && Snd.ac.state !== 'running') Snd.ac.resume().catch(() => {}); });

// ---------- tiny 3x5 pixel font for ranks and numbers on the canvas ----------
const F3 = {
  '0':'111101101101111','1':'010110010010111','2':'111001111100111','3':'111001111001111','4':'101101111001001',
  '5':'111100111001111','6':'111100111101111','7':'111001010010010','8':'111101111101111','9':'111101111001111',
  'A':'010101111101101','J':'001001001101010','Q':'010101101111011','K':'101101110101101',':':'000010000010000',' ':'000000000000000',
  '-':'000000111000000',
  'B':'110101110101110','C':'011100100100011','D':'110101101101110','E':'111100110100111','F':'111100110100100','G':'011100101101011','H':'101101111101101','I':'111010010010111','L':'100100100100111','M':'101111111101101','N':'110101101101101','O':'010101101101010','P':'110101110100100','R':'110101110101101','S':'011100010001110','T':'111010010010010','U':'101101101101111','V':'101101101101010','W':'101101111111101','X':'101101010101101','Y':'101101010010010','Z':'111001010100111','+':'000010111010000','/':'001001010100100','.':'000000000000010',
};
function text3(ctx, s, px, py, col, sc = 1) {
  ctx.fillStyle = col; s = String(s).toUpperCase();
  let cx = px;
  for (const ch of s) {
    const g = F3[ch]; if (g) for (let i = 0; i < 15; i++) if (g[i] === '1') ctx.fillRect(cx + (i % 3) * sc, py + ((i / 3) | 0) * sc, sc, sc);
    cx += 4 * sc;
  }
  return cx - px;
}
const w3 = s => String(s).length * 4 - 1;

// ---------- the deck ----------
// opts: { fire:'ROTATE', boost:'DROP', aux:'HOLD', shoulder:'PAUSE', repeat:{delay,rate} }
// handlers: onDir(dx,dy,isRepeat), onFire(), onBoost(), onAux(), onShoulder(), onDirUp()
function deck(opts, h) {
  const pad = {};
  const label = (b, t) => { if (b) b.firstChild.textContent = t; };
  pad.label = label;
  // held directions (stick or keys) with auto-repeat
  const held = { x: 0, y: 0 }; let rt = null;
  const rep = opts.repeat || { delay: 200, rate: 80 };
  const setDir = (x, y) => {
    if (x === held.x && y === held.y) return;
    held.x = x; held.y = y; clearTimeout(rt);
    if (!x && !y) { h.onDirUp && h.onDirUp(); return; }
    h.onDir(x, y, false);
    const tick = () => { if (!held.x && !held.y) return; h.onDir(held.x, held.y, true); rt = setTimeout(tick, (held.y > 0 && opts.fastDown) ? opts.fastDown : rep.rate); };
    rt = setTimeout(tick, rep.delay);
  };
  pad.held = held;
  if (TOUCH) {
    document.documentElement.classList.add('pw-touch');
    const d = document.createElement('div'); d.className = 'deck';
    d.innerHTML = '<div class="joy" aria-label="Stick"><div class="gate"></div><div class="cap"><i></i></div></div><div class="minis"></div>';
    document.body.appendChild(d);
    const key = (cls, lab, onDown, onUp, where = d) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'pk ' + cls; b.innerHTML = '<span>' + lab + '</span>';
      let id = null;
      b.addEventListener('pointerdown', e => { e.stopPropagation(); e.preventDefault(); Snd.init(); id = e.pointerId; try { b.setPointerCapture(e.pointerId); } catch (err) {} b.classList.add('on'); onDown && onDown(); });
      const up = e => { if (e.pointerId !== id) return; id = null; b.classList.remove('on'); onUp && onUp(); };
      b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up);
      b.addEventListener('contextmenu', e => e.preventDefault());
      where.appendChild(b); return b;
    };
    const minis = d.querySelector('.minis');
    pad.fire = key('pk-fire', opts.fire, () => h.onFire && h.onFire(), () => h.onFireUp && h.onFireUp());
    pad.boost = key('pk-boost', opts.boost, () => h.onBoost && h.onBoost(), () => h.onBoostUp && h.onBoostUp());
    if (opts.aux) pad.aux = key('pk-aux', opts.aux, () => h.onAux && h.onAux());
    if (opts.shoulder) pad.sh = key('sh sh-r', opts.shoulder, () => h.onShoulder && h.onShoulder());
    key('pk-mini', 'GAMES', () => { document.documentElement.classList.add('fd-out'); setTimeout(() => { location.href = '../index.html'; }, 240); }, null, minis);
    pad.mute = key('pk-mini', Snd.muted ? 'SOUND' : 'MUTE', () => { Snd.setMuted(!Snd.muted); label(pad.mute, Snd.muted ? 'SOUND' : 'MUTE'); }, null, minis);
    // stick: spring-centred thumb cap, read as 8-way (here 4-way: the larger axis wins) once past a third of its travel
    // 4-way games read the stick from where the thumb landed, so a swipe up that starts below the centre is an up, not a
    // down then an up (that turned Bag Train round). Analog games keep the fixed centre they were tuned with.
    const joy = d.querySelector('.joy'), cap = joy.querySelector('.cap'); let sid = null, ox = 0, oy = 0;
    const rel = !h.onStick;
    const mv = e => {
      const r = joy.getBoundingClientRect(), R = r.width * .34;
      let dx = e.clientX - (rel ? ox : r.left + r.width / 2), dy = e.clientY - (rel ? oy : r.top + r.height / 2); const m = Math.hypot(dx, dy);
      if (m > R) { dx *= R / m; dy *= R / m; }
      cap.style.transform = `translate(${dx}px,${dy}px)`;
      const ax = dx / R, ay = dy / R;
      h.onStick && h.onStick(ax, ay);   // analog games read the stick directly
      // a thumb drifting off the axis it is pushing along should not flip to the other one, so the current axis
      // holds until the other is clearly stronger
      const X = Math.abs(ax), Y = Math.abs(ay);
      if (Math.hypot(ax, ay) < .4) setDir(0, 0);
      else if (held.x && X > .25 && Y < X * 1.6) setDir(Math.sign(ax), 0);
      else if (held.y && Y > .25 && X < Y * 1.6) setDir(0, Math.sign(ay));
      else if (X > Y) setDir(Math.sign(ax), 0); else setDir(0, Math.sign(ay));
    };
    joy.addEventListener('pointerdown', e => { e.preventDefault(); Snd.init(); sid = e.pointerId; ox = e.clientX; oy = e.clientY; try { joy.setPointerCapture(e.pointerId); } catch (err) {} joy.classList.add('on'); mv(e); });
    joy.addEventListener('pointermove', e => { if (e.pointerId === sid) mv(e); });
    const ju = e => { if (e.pointerId !== sid) return; sid = null; joy.classList.remove('on'); cap.style.transform = ''; setDir(0, 0); h.onStick && h.onStick(0, 0); };
    joy.addEventListener('pointerup', ju); joy.addEventListener('pointercancel', ju); joy.addEventListener('lostpointercapture', ju);
    document.addEventListener('gesturestart', e => e.preventDefault());
  }
  // keyboard
  const dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1], a: [-1, 0], d: [1, 0], w: [0, -1], s: [0, 1] };
  const down = new Set();
  const kdir = () => {
    let x = 0, y = 0; for (const k of down) { const v = dirs[k]; if (v) { x = v[0] || x; y = v[1] || y; } }
    if (h.onStick) { const m = Math.hypot(x, y) || 1; h.onStick(x / m, y / m); }
    if (x && y) y = 0; setDir(x, y);
  };
  addEventListener('keydown', e => {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    Snd.init();
    if (dirs[k]) { e.preventDefault(); if (!down.has(k)) { down.add(k); kdir(); } return; }
    if (e.repeat) return;
    if (k === ' ' || k === 'Enter') { e.preventDefault(); h.onFire && h.onFire(); }
    else if (k === 'Shift' || k === 'x') h.onBoost && h.onBoost();
    else if ((k === 'b' || k === 'c') && h.onAux) h.onAux();
    else if (k === 'z') h.onAux && h.onAux();
    else if (k === 'p' || k === 'Escape') h.onShoulder && h.onShoulder();
    else if (k === 'm') { Snd.setMuted(!Snd.muted); label(pad.mute, Snd.muted ? 'SOUND' : 'MUTE'); }
  });
  addEventListener('keyup', e => {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (dirs[k]) { down.delete(k); kdir(); }
    if (k === ' ' || k === 'Enter') h.onFireUp && h.onFireUp();
    if (k === 'Shift' || k === 'x') h.onBoostUp && h.onBoostUp();
  });
  addEventListener('blur', () => { down.clear(); setDir(0, 0); h.onStick && h.onStick(0, 0); });
  return pad;
}

function canvas(W, H) {
  const cv = document.getElementById('game'); cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d'); ctx.imageSmoothingEnabled = false;
  // map a pointer to canvas pixels
  const at = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * W, (e.clientY - r.top) / r.height * H]; };
  return { cv, ctx, at };
}
const store = {
  get(k, d) { try { const v = localStorage.getItem('pw.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('pw.' + k, JSON.stringify(v)); } catch (e) {} },
};

window.PA = { TOUCH, Snd, deck, canvas, text3, w3, store };
})();
