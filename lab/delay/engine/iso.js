/* Delay mode: isometric helpers for the two builder games (15 Layover, 16 Ironvale).
   Everything is drawn in code at a high resolution and smoothed (no pixel art, no image files): lit boxes and roofs,
   cylinders, trees, a night pass where lit windows glow, and touch input for the canvas (tap, drag to pan, pinch to zoom).
   Light comes from the west: faces towards the viewer's left are lit, faces to the right are in shade. */
(function () {
'use strict';
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };
const hex = c => { c = String(c).replace('#', ''); if (c.length === 3) c = c.split('').map(x => x + x).join(''); const n = parseInt(c, 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
const toHex = a => '#' + a.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const shade = (c, k) => toHex(hex(c).map(v => k < 0 ? v * (1 + k) : v + (255 - v) * k));
const mix = (a, b, t) => { const A = hex(a), B = hex(b); return toHex(A.map((v, i) => v + (B[i] - v) * t)); };
const rgba = (c, a) => { const [r, g, b] = hex(c); return `rgba(${r},${g},${b},${a})`; };
const hash = (x, y, s = 0) => { let h = (x * 374761393 + y * 668265263 + s * 982451653) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
function rng(seed) { let s = (seed >>> 0) || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
// smooth value noise, 0..1
function noise(x, y, s = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function poly(g, pts) { g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]); g.closePath(); }
function fill(g, pts, f) { poly(g, pts); g.fillStyle = f; g.fill(); }
// a vertical gradient over a shape: lighter at the top
function vg(g, pts, col, k = .08) {
  const ys = pts.map(p => p[1]), t = Math.min(...ys), b = Math.max(...ys) + 1;
  const gr = g.createLinearGradient(0, t, 0, b); gr.addColorStop(0, shade(col, k)); gr.addColorStop(1, shade(col, -k)); return gr;
}

// A sprite for something standing on fw x fd tiles, up to hmax px tall. draw(g, P) where P(x, y, z) maps footprint
// coordinates (0..fw, 0..fd, height px) into the sprite. Blit it with its (ox, oy) on the footprint's north corner.
function sprite(TW, TH, fw, fd, hmax, draw, pad = 6) {
  const hw = TW / 2, hh = TH / 2, c = mk((fw + fd) * hw + pad * 2, (fw + fd) * hh + hmax + pad * 2), g = c.getContext('2d');
  const ox = fd * hw + pad, oy = hmax + pad, P = (x, y, z = 0) => [ox + (x - y) * hw, oy + (x + y) * hh - z];
  draw(g, P, c);
  return { c, ox, oy, fw, fd };
}

// a lit box on [x, x+w] x [y, y+d], from height z up h px
function box(g, P, x, y, w, d, z, h, col, o = {}) {
  const top = o.top || shade(col, .18), L = o.left || col, R = o.right || shade(col, -.32);
  const Wb = P(x, y + d, z), Sb = P(x + w, y + d, z), Eb = P(x + w, y, z);
  const Wt = P(x, y + d, z + h), St = P(x + w, y + d, z + h), Et = P(x + w, y, z + h), Nt = P(x, y, z + h);
  fill(g, [Wt, St, Sb, Wb], vg(g, [Wt, Sb], L, .07));
  fill(g, [St, Et, Eb, Sb], vg(g, [Et, Sb], R, .07));
  if (!o.noTop) fill(g, [Nt, Et, St, Wt], top);
  // a soft dark line where the walls meet the ground, and a light edge along the top
  if (z === 0 && !o.noAO) { g.strokeStyle = 'rgba(0,0,0,.28)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(Wb[0], Wb[1]); g.lineTo(Sb[0], Sb[1]); g.lineTo(Eb[0], Eb[1]); g.stroke(); }
  g.strokeStyle = 'rgba(255,255,255,.22)'; g.lineWidth = 1; g.beginPath(); g.moveTo(Wt[0], Wt[1]); g.lineTo(St[0], St[1]); g.stroke();
  g.strokeStyle = 'rgba(0,0,0,.12)'; g.beginPath(); g.moveTo(St[0], St[1]); g.lineTo(Sb[0], Sb[1]); g.stroke();
}
// a point on the left (south-west) or right (south-east) wall of a box: u along the wall 0..1, v height px
const wallPt = (P, x, y, w, d, side, u, v) => side === 'L' ? P(x + w * u, y + d, v) : P(x + w, y + d - d * u, v);
// windows on a wall: rows x cols, from z0 to z1 px. lit(r, c) for the night pass; glass colour by day.
function windows(g, P, x, y, w, d, side, z0, z1, rows, cols, o = {}) {
  const gw = o.gw || .5, gh = o.gh || .55, out = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const u0 = (c + (1 - gw) / 2) / cols, u1 = (c + (1 + gw) / 2) / cols;
    const fz = z0 + (z1 - z0) * r / rows, fz1 = z0 + (z1 - z0) * (r + 1) / rows, v0 = fz + (fz1 - fz) * (1 - gh) / 2, v1 = fz + (fz1 - fz) * (1 + gh) / 2;
    const q = [wallPt(P, x, y, w, d, side, u0, v1), wallPt(P, x, y, w, d, side, u1, v1), wallPt(P, x, y, w, d, side, u1, v0), wallPt(P, x, y, w, d, side, u0, v0)];
    out.push({ q, r, c });
    if (o.glow) { if (o.lit(r, c)) { g.shadowColor = 'rgba(255,196,96,.9)'; g.shadowBlur = 6; fill(g, q, o.glowCol || '#ffd27a'); g.shadowBlur = 0; } }
    else { const sh = side === 'L' ? 0 : -.22; fill(g, q, vg(g, q, shade(o.glass || '#7fa4c4', sh), .12)); if (o.sill) { g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1; g.beginPath(); g.moveTo(q[3][0], q[3][1]); g.lineTo(q[2][0], q[2][1]); g.stroke(); } }
  }
  return out;
}
// hip roof over [x, x+w] x [y, y+d] at height z, rising r px
function roof(g, P, x, y, w, d, z, r, col) {
  const N = P(x, y, z), E = P(x + w, y, z), S = P(x + w, y + d, z), Wp = P(x, y + d, z);
  const lit = shade(col, .12), dark = shade(col, -.34), mid = shade(col, -.12);
  if (w >= d) {
    const R1 = P(x + d / 2, y + d / 2, z + r), R2 = P(x + w - d / 2, y + d / 2, z + r);
    fill(g, [N, E, R2, R1], mid); fill(g, [N, R1, Wp], shade(col, -.04)); fill(g, [E, S, R2], dark); fill(g, [Wp, S, R2, R1], vg(g, [R1, S], lit, .06));
  } else {
    const R1 = P(x + w / 2, y + w / 2, z + r), R2 = P(x + w / 2, y + d - w / 2, z + r);
    fill(g, [N, R1, R2, Wp], shade(col, -.04)); fill(g, [N, E, R1], mid); fill(g, [E, S, R2, R1], dark); fill(g, [Wp, R2, S], vg(g, [R2, S], lit, .06));
  }
  g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 1; g.beginPath(); g.moveTo(Wp[0], Wp[1]); g.lineTo(S[0], S[1]); g.lineTo(E[0], E[1]); g.stroke();
}
// a vertical cylinder centred on (cx, cy), radius rt tiles, from z up h px; taper < 1 narrows the top
function cyl(g, P, TW, TH, cx, cy, z, rt, h, col, taper = 1) {
  const [bx, by] = P(cx, cy, z), [tx, ty] = P(cx, cy, z + h), rx = rt * TW * .7071, ry = rt * TH * .7071, rx2 = rx * taper, ry2 = ry * taper;
  const gr = g.createLinearGradient(bx - rx, 0, bx + rx, 0);
  gr.addColorStop(0, shade(col, .1)); gr.addColorStop(.35, shade(col, .22)); gr.addColorStop(1, shade(col, -.4));
  g.beginPath(); g.moveTo(bx - rx, by); g.lineTo(tx - rx2, ty); g.ellipse(tx, ty, rx2, ry2, 0, Math.PI, 0, true); g.lineTo(bx + rx, by); g.ellipse(bx, by, rx, ry, 0, 0, Math.PI); g.closePath(); g.fillStyle = gr; g.fill();
  g.beginPath(); g.ellipse(tx, ty, rx2, ry2, 0, 0, Math.PI * 2); g.fillStyle = shade(col, .2); g.fill();
  return [tx, ty, rx2, ry2];
}
// a soft round shadow on the ground
function blob(g, x, y, rx, ry, a = .25) { const gr = g.createRadialGradient(x, y, 0, x, y, rx); gr.addColorStop(0, `rgba(0,0,0,${a})`); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.save(); g.translate(x, y); g.scale(1, ry / rx); g.translate(-x, -y); g.fillStyle = gr; g.beginPath(); g.arc(x, y, rx, 0, Math.PI * 2); g.fill(); g.restore(); }
// a leafy tree or a conifer standing at (x, y) px, s = scale
function tree(g, x, y, s, kind, seed = 0) {
  const r = rng(seed * 7919 + 13);
  blob(g, x + 7 * s, y + 1 * s, 15 * s, 7 * s, .28);
  g.fillStyle = '#5a3d27'; g.fillRect(x - 1.6 * s, y - 12 * s, 3.2 * s, 12 * s); g.fillStyle = '#3d2919'; g.fillRect(x + .4 * s, y - 12 * s, 1.2 * s, 12 * s);
  if (kind === 'pine') {
    for (let i = 0; i < 3; i++) {
      const by = y - (8 + i * 9) * s, w = (13 - i * 3.2) * s, h = 15 * s;
      const gr = g.createLinearGradient(x - w, 0, x + w, 0); gr.addColorStop(0, '#5f9b4b'); gr.addColorStop(.45, '#3f7a39'); gr.addColorStop(1, '#1f4a26');
      g.beginPath(); g.moveTo(x, by - h); g.lineTo(x + w, by); g.quadraticCurveTo(x, by + 4 * s, x - w, by); g.closePath(); g.fillStyle = gr; g.fill();
    }
    return;
  }
  const hues = [['#9ad46a', '#5ea245', '#2c6a2c'], ['#b5d65e', '#7aa83c', '#3f6b25'], ['#8cc97a', '#4f9a52', '#24603a']][Math.floor(r() * 3)];
  const blobs = [[0, -20, 11], [-7, -15, 8], [7, -14, 8.5], [2, -27, 7.5]];
  for (const [dx, dy, rr] of blobs) {
    const cx = x + (dx + (r() - .5) * 2) * s, cy = y + (dy + (r() - .5) * 2) * s, R = rr * s * (.9 + r() * .2);
    const gr = g.createRadialGradient(cx - R * .45, cy - R * .5, R * .1, cx, cy, R);
    gr.addColorStop(0, hues[0]); gr.addColorStop(.55, hues[1]); gr.addColorStop(1, hues[2]);
    g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fill();
  }
}

// the ground diamond of a tile at world px (wx, wy) = its north corner
const diamond = (wx, wy, hw, hh, e = .6) => [[wx, wy - e], [wx + hw + e, wy + hh], [wx, wy + hh * 2 + e], [wx - hw - e, wy + hh]];

// Night: multiply the scene towards blue, then add glows. a = 0 (day) .. 1 (deep night); warm = 0..1 dusk tint
function grade(ctx, W, H, a, warm) {
  if (a <= .01 && warm <= .01) return;
  ctx.save(); ctx.globalCompositeOperation = 'multiply';
  const r = 255 - a * 200 + warm * 0, gg = 255 - a * 185 - warm * 50, b = 255 - a * 120 - warm * 110;
  ctx.fillStyle = `rgb(${r | 0},${gg | 0},${b | 0})`; ctx.fillRect(0, 0, W, H); ctx.restore();
}
// a soft light: one cached radial sprite per colour, drawn scaled (a fresh gradient per light was slow)
const GL = new Map();
function glow(ctx, x, y, r, col, a) {
  let c = GL.get(col); if (!c) { c = mk(64, 64); const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, rgba(col, 1)); gr.addColorStop(.4, rgba(col, .45)); gr.addColorStop(1, rgba(col, 0)); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); GL.set(col, c); }
  const ga = ctx.globalAlpha; ctx.globalAlpha = ga * a; ctx.drawImage(c, x - r, y - r, r * 2, r * 2); ctx.globalAlpha = ga;
}

// a hi-res, smoothed canvas for the builder games
function canvas(W, H) {
  const cv = document.getElementById('game'); cv.width = W; cv.height = H; cv.style.imageRendering = 'auto';
  const ctx = cv.getContext('2d'); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  return { cv, ctx };
}
// Touch and mouse on the canvas: tap, drag (pan or paint), pinch and wheel to zoom. Coordinates in canvas px.
function input(cv, W, H, h) {
  const pts = new Map(); let mode = null, start = null, last = null, pd = 0, moved = 0, downAt = 0;
  const at = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * W, (e.clientY - r.top) / r.height * H]; };
  const two = () => { const [a, b] = [...pts.values()]; return [Math.hypot(a[0] - b[0], a[1] - b[1]), (a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
  cv.addEventListener('pointerdown', e => {
    e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch (err) {}
    pts.set(e.pointerId, at(e)); h.wake && h.wake();
    if (pts.size === 1) { start = last = at(e); mode = 'tap'; moved = 0; downAt = performance.now(); }
    else if (pts.size === 2) { if (mode === 'paint') h.paintEnd && h.paintEnd(); mode = 'pinch'; pd = two()[0]; }
  });
  cv.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return; const p = at(e); pts.set(e.pointerId, p);
    if (mode === 'pinch' && pts.size === 2) { const [d, mx, my] = two(); if (pd > 0) h.zoom && h.zoom(d / pd, mx, my); pd = d; return; }
    if (mode === 'tap') { moved = Math.hypot(p[0] - start[0], p[1] - start[1]); if (moved > W * .018) { mode = h.dragStart && h.dragStart(start[0], start[1], performance.now() - downAt) === 'paint' ? 'paint' : 'pan'; if (mode === 'paint') h.paint(start[0], start[1]); } }
    if (mode === 'pan') h.pan && h.pan(p[0] - last[0], p[1] - last[1]);
    if (mode === 'paint') h.paint(p[0], p[1]);
    last = p;
  });
  const up = e => {
    if (!pts.has(e.pointerId)) return; pts.delete(e.pointerId);
    if (mode === 'tap' && pts.size === 0) h.tap && h.tap(start[0], start[1], performance.now() - downAt);
    if (mode === 'paint') h.paintEnd && h.paintEnd();
    if (pts.size === 0) { mode = null; h.panEnd && h.panEnd(); } else if (mode === 'pinch') { mode = 'pan'; last = [...pts.values()][0]; }
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', e => { e.preventDefault(); const p = at(e); h.zoom && h.zoom(e.deltaY < 0 ? 1.1 : 1 / 1.1, p[0], p[1]); }, { passive: false });
  cv.addEventListener('contextmenu', e => e.preventDefault());
}
// rounded glass panel for the HUD
function panel(ctx, x, y, w, h, r = 14, a = .62) {
  ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h);
  ctx.fillStyle = `rgba(14,16,22,${a})`; ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,.14)'; ctx.lineWidth = 1.5; ctx.stroke();
}
const UI = '600 {s}px -apple-system, "SF Pro Text", system-ui, "Segoe UI", Roboto, sans-serif';
const font = (s, w) => UI.replace('{s}', s).replace('600', w || '600');

window.ISO = { mk, hex, shade, mix, rgba, hash, rng, noise, poly, fill, vg, sprite, box, wallPt, windows, roof, cyl, blob, tree, diamond, grade, glow, canvas, input, panel, font };
})();
