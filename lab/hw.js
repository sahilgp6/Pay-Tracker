/* Pay Tracker Lab: Field hardware controls (build 116).
   Adapted from the FIELD pack (zerowing.in/field): nine Web Components in one file, with Pay Tracker additions:
   attribute labels and ranges, compact="" crop, a graphite finish for dark mode, the iPhone haptic switch, a file-pick
   mode for the slot loader and a live text box for search. Loaded only by field.js; the app works without it. */

// Shared 60 FPS Machined Hardware Engine (Braun × Teenage Engineering · FIELD v2)
// Seamless CNC bead-blasted aluminum surface shaders, procedural micro-grain anodization,
// multi-tier ambient occlusion & directional contact shadows, razor-tight keycap sockets,
// pinpoint laser-drilled micro-LEDs, and 48 kHz procedural mechanical foley.

export const STAGE_W = 420;
export const STAGE_H = 260;
export const CX = 210;
export const CY = 132;

export const clamp = (v, lo = 0, hi = 1) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const seg = (v, a, b) => clamp((v - a) / (b - a));
export const smoothstep = (t) => {
  t = clamp(t);
  return t * t * (3 - 2 * t);
};

export function lerpColor(a, b, t) {
  t = clamp(t);
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const r = Math.round(((pa >> 16) & 255) + (((pb >> 16) & 255) - ((pa >> 16) & 255)) * t);
  const g = Math.round(((pa >> 8) & 255) + (((pb >> 8) & 255) - ((pa >> 8) & 255)) * t);
  const bl = Math.round((pa & 255) + ((pb & 255) - (pa & 255)) * t);
  return '#' + ((1 << 24) + (r << 16) + (g << 8) + bl).toString(16).slice(1);
}

// ---------------------------------------------------------------------------
// Second-Order Mechanical Spring
// ---------------------------------------------------------------------------
export class Spring {
  constructor(value = 0, stiffness = 380, damping = 30) {
    this.value = value;
    this.target = value;
    this.v = 0;
    this.stiffness = stiffness;
    this.damping = damping;
  }

  step(dt) {
    const sub = 4;
    const h = Math.min(dt, 0.033) / sub;
    for (let i = 0; i < sub; i++) {
      const f = -this.stiffness * (this.value - this.target) - this.damping * this.v;
      this.v += f * h;
      this.value += this.v * h;
    }
    return this.value;
  }

  snap(val) {
    this.value = val;
    this.target = val;
    this.v = 0;
  }

  impulse(vel) {
    this.v += vel;
  }

  isSettled(eps = 0.0005) {
    return Math.abs(this.value - this.target) < eps && Math.abs(this.v) < eps * 6;
  }
}

// ---------------------------------------------------------------------------
// 48 kHz Procedural Hardware Foley (Buckling domes, brass detents, relays)
// ---------------------------------------------------------------------------
class HardwareFoley {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this._noiseBuf = null;
  }

  _ensure() {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (this.ctx && !this._noiseBuf) {
      const len = Math.floor(this.ctx.sampleRate * 0.12);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this._noiseBuf = buf;
    }
    return this.ctx;
  }

  _burst(freq, q, dur, gain, offset = 0) {
    const ctx = this._ensure();
    if (!ctx || !this._noiseBuf) return;
    const t = ctx.currentTime + offset;
    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(freq, t);
    bp.Q.setValueAtTime(q, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(bp).connect(g).connect(ctx.destination);
    src.start(t);
    src.stop(t + dur + 0.005);
  }

  _tone(f0, f1, dur, gain, type = 'sine', offset = 0) {
    const ctx = this._ensure();
    if (!ctx) return;
    const t = ctx.currentTime + offset;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.005);
  }

  domeDown() {
    this._burst(2700, 3.4, 0.015, 0.15);
    this._tone(180, 84, 0.026, 0.13, 'triangle');
  }

  domeUp() {
    this._burst(3450, 4.2, 0.011, 0.085);
    this._tone(275, 145, 0.016, 0.055, 'sine');
  }

  detentTick(step = 0) {
    const pitch = 3900 + (step % 8) * 130;
    this._burst(pitch, 5.8, 0.008, 0.10);
    this._tone(980 + (step % 6) * 42, 540, 0.011, 0.05, 'triangle');
  }

  toggleThrow(on = true) {
    this._burst(on ? 2150 : 1800, 2.6, 0.020, 0.16);
    this._tone(on ? 235 : 185, 76, 0.032, 0.14, 'triangle');
    this._burst(on ? 4200 : 3300, 4.8, 0.011, 0.08, 0.013);
  }

  guardFlip(open = true) {
    this._burst(open ? 3200 : 2300, 3.8, 0.016, 0.10);
    this._tone(open ? 540 : 390, open ? 780 : 220, 0.022, 0.055, 'sine');
  }

  latchSlide() {
    this._burst(1900, 2.4, 0.038, 0.065);
    this._burst(3500, 4.4, 0.013, 0.12, 0.032);
    this._tone(215, 98, 0.022, 0.10, 'triangle', 0.032);
  }

  tensionClick(p = 0.5) {
    const f = 1450 + p * 2250;
    this._burst(f, 5.2, 0.007, 0.045 + p * 0.055);
  }

  piezoConfirm() {
    this._tone(1568, 1568, 0.034, 0.048, 'sine', 0);
    this._tone(2093, 2093, 0.062, 0.052, 'sine', 0.042);
  }

  piezoAlert() {
    this._tone(620, 460, 0.058, 0.075, 'triangle', 0);
  }
}

export const foley = new HardwareFoley();

// ---------------------------------------------------------------------------
// Museum-Grade Braun × Teenage Engineering Industrial Geometry Builders
// Zero clumsy corner screws, zero clunky grey offset skirts — pure CNC unibody
// milled aluminum with precision chamfers, bead-blasted texture & real light.
// ---------------------------------------------------------------------------

/** Seamless CNC-milled anodized aluminum unibody block */
export function unibodyMarkup(u, x, y, w, h, r = 16) {
  return `
    <g class="hw-unibody">
      <!-- 1. Broad soft studio ambient occlusion on the desk -->
      <rect x="${x + 4}" y="${y + 11}" width="${w - 8}" height="${h - 2}" rx="${r}"
        fill="rgba(26, 24, 20, 0.13)" filter="url(#${u}-ao-wide)"/>
      <!-- 2. Tight crisp contact shadow right under machined chamfer -->
      <rect x="${x + 1}" y="${y + 3.5}" width="${w - 2}" height="${h}" rx="${r}"
        fill="rgba(24, 22, 18, 0.22)" filter="url(#${u}-ao-tight)"/>
      <!-- 3. Subtle 2px CNC chamfered lower thickness rim (never a clunky grey block) -->
      <rect x="${x}" y="${y + 2.2}" width="${w}" height="${h}" rx="${r}"
        fill="url(#${u}-alu-chamfer)"/>
      <!-- 4. Bead-blasted anodized aluminum top slab -->
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"
        fill="url(#${u}-alu-slab)"/>
      <!-- 5. Procedural fine bead-blast anodization micro-grain -->
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"
        fill="#FFFFFF" opacity="0.032" filter="url(#${u}-bead-grain)" pointer-events="none"/>
      <!-- 6. Razor-sharp top specular machined bevel highlight -->
      <rect x="${x + 0.6}" y="${y + 0.6}" width="${w - 1.2}" height="${h - 1.2}" rx="${Math.max(1, r - 0.6)}"
        fill="none" stroke="url(#${u}-alu-spec)" stroke-width="1.15"/>
      <!-- 7. Ultra-crisp outer CNC perimeter hairline -->
      <rect x="${x + 0.25}" y="${y + 0.25}" width="${w - 0.5}" height="${h - 0.5}" rx="${Math.max(1, r - 0.25)}"
        fill="none" stroke="rgba(28, 26, 22, 0.14)" stroke-width="0.65"/>
    </g>
  `;
}

/** Razor-tight CNC-milled socket recess (like OP-1 Field key cutout — dark moat + crisp lower aluminum catchlight) */
export function socketMarkup(u, x, y, w, h, r = 10) {
  return `
    <g class="hw-socket">
      <!-- Subtle bright catchlight on the bottom machined chamfer edge of the cutout -->
      <rect x="${x}" y="${y + 0.9}" width="${w}" height="${h}" rx="${r}"
        fill="none" stroke="rgba(255,255,255,0.78)" stroke-width="1"/>
      <!-- Deep dark machined clearance socket -->
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"
        fill="url(#${u}-socket-floor)"/>
      <!-- Crisp upper inner-wall shadow lip -->
      <rect x="${x + 0.4}" y="${y + 0.4}" width="${w - 0.8}" height="${h - 0.8}" rx="${Math.max(1, r - 0.4)}"
        fill="none" stroke="rgba(16, 15, 13, 0.45)" stroke-width="0.9"/>
    </g>
  `;
}

/** Flush sapphire-black recessed OLED lens bezel (OP-1 Field / TP-7 precision glass) */
export function oledFrameMarkup(u, x, y, w, h, r = 8) {
  return `
    <g class="hw-oled-frame">
      <!-- Crisp machined bottom chamfer catchlight on aluminum housing -->
      <rect x="${x - 0.3}" y="${y + 0.9}" width="${w + 0.6}" height="${h}" rx="${r}"
        fill="none" stroke="rgba(255,255,255,0.82)" stroke-width="0.95"/>
      <!-- Deep obsidian sapphire glass substrate -->
      <rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"
        fill="url(#${u}-oled-glass)"/>
      <!-- Subtle recessed top shadow cast by the aluminum bezel onto the glass -->
      <rect x="${x + 0.5}" y="${y + 0.5}" width="${w - 1}" height="${h - 1}" rx="${Math.max(1, r - 0.5)}"
        fill="none" stroke="rgba(0,0,0,0.58)" stroke-width="1.2"/>
    </g>
  `;
}

/** Pinpoint laser-drilled micro-LED directly in anodized aluminum (zero clunky grey collar!) */
export function pinholeLedMarkup(u, cx, cy, cls = 'led-dot', r = 2.45) {
  return `
    <g class="hw-led">
      <!-- Microscopic chamfer catchlight at bottom lip of drilled hole -->
      <circle cx="${cx}" cy="${(cy + 0.55).toFixed(2)}" r="${(r + 0.55).toFixed(2)}" fill="rgba(255,255,255,0.75)"/>
      <!-- Subtle tight rim scatter when lit (never a muddy wide blob) -->
      <circle class="${cls}-halo" cx="${cx}" cy="${cy}" r="${(r * 2.1).toFixed(2)}" fill="#19C362" opacity="0" filter="url(#${u}-led-tight)"/>
      <!-- Precision laser-drilled pinhole bezel -->
      <circle cx="${cx}" cy="${cy}" r="${(r + 0.45).toFixed(2)}" fill="rgba(22,20,17,0.55)"/>
      <!-- Jewel optical core -->
      <circle class="${cls}" cx="${cx}" cy="${cy}" r="${r.toFixed(2)}" fill="#33353A"/>
      <!-- Pinpoint lens specular dot -->
      <circle cx="${(cx - r * 0.28).toFixed(2)}" cy="${(cy - r * 0.28).toFixed(2)}" r="${(r * 0.26).toFixed(2)}"
        fill="#FFFFFF" opacity="0.55" pointer-events="none"/>
    </g>
  `;
}

/** Precision Dieter Rams perforated acoustic dot-grid (razor-crisp micro-holes) */
export function microGrilleMarkup(x, y, cols, rows, pitch = 5.2, r = 0.95) {
  let out = '<g class="hw-grille">';
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const cx = x + col * pitch;
      const cy = y + row * pitch;
      out += `<circle cx="${cx.toFixed(1)}" cy="${(cy + 0.45).toFixed(1)}" r="${r}" fill="rgba(255,255,255,0.72)"/>`;
      out += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r}" fill="#4A4843" opacity="0.72"/>`;
    }
  }
  return out + '</g>';
}


// ---------------------------------------------------------------------------
// Dark mode (Pay Tracker Lab): graphite anodised finish. Orange, green and amber
// keys and LEDs keep their colour; light surfaces go dark; dark ink goes light.
// theme="dark" | "light" | (unset: follow the system setting)
// ---------------------------------------------------------------------------
const _darkMQ = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
function _hsl(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function _hex(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return '#' + [r, g, b].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('');
}
export function darkTone(hex, el, attr) {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return hex;
  const up = hex.toUpperCase();
  if (up === '#FFFFFF') return attr === 'stroke' ? '#6B6F76' : hex;
  if (up === '#000000') return hex;
  const [h, s, l] = _hsl(hex);
  if (s > 0.28 && l > 0.12 && l < 0.92) return hex;            // keys, LEDs, accents keep their colour
  const ink = el.tagName === 'text' || el.tagName === 'tspan' || attr === 'stroke';
  const textEl = el.tagName === 'text' || el.tagName === 'tspan';
  if (ink) return l < 0.5 && l > (textEl ? 0.04 : 0.16) ? _hex(h, s * 0.6, 0.93 - l * 0.7) : hex;
  return l >= 0.5 ? _hex(h, Math.min(s, 0.04), 0.1 + (1 - l) * 0.55) : hex;
}
const _ATTRS = ['fill', 'stroke', 'stop-color'];

// ---------------------------------------------------------------------------
// Base Web Component for All 9 FIELD v2 Machined Hardware Interactions
// ---------------------------------------------------------------------------
let _uid = 0;

export class HardwareStageBase extends HTMLElement {
  constructor(hintText = 'Click to interact') {
    super();
    this.attachShadow({ mode: 'open' });
    this.uid = `hw${++_uid}`;
    this.hintText = hintText;
    this._raf = 0;
    this._lastNow = 0;
    this.t = 0;
  }

  connectedCallback() {
    if (this._mounted) return;
    this._mounted = true;
    const u = this.uid;
    // Pay Tracker Lab: compact="" crops the stage to the hardware body (box() per control) and drops the hint line
    this.vb = this.hasAttribute('compact') && this.box ? this.box() : [0, 0, STAGE_W, STAGE_H];
    const crop = (this.getAttribute('crop') || '').split(/[ ,]+/).map(Number);   // crop="x y w h" overrides box()
    if (crop.length === 4 && crop.every((n) => isFinite(n))) this.vb = crop;
    if (this.hasAttribute('compact')) this.hintText = '';
    this.shadowRoot.innerHTML = `
      <style>
        :host {
          display: block;
          width: 100%;
          height: 100%;
          user-select: none;
          -webkit-user-select: none;
          touch-action: pan-y;   /* Pay Tracker Lab: a swipe that starts on a control still scrolls the page */
          outline: none;
        }
        svg.stage {
          display: block;
          width: 100%;
          height: 100%;
          background: var(--stage-bg, transparent);
          overflow: visible;
        }
        text {
          font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Helvetica Neue", sans-serif;
          pointer-events: none;
        }
        .mono {
          font-family: "SF Mono", ui-monospace, Menlo, Consolas, monospace;
          font-variant-numeric: tabular-nums;
        }
        .engraved {
          font-size: 8px;
          font-weight: 650;
          letter-spacing: 0.14em;
          fill: #6F6C65;
          text-transform: uppercase;
        }
        .t-hint {
          font-size: 10.5px;
          font-weight: 500;
          letter-spacing: 0.01em;
          fill: rgba(42, 40, 35, 0.38);
          text-anchor: middle;
          opacity: 0;
          transition: opacity 0.22s ease;
        }
        .t-hint.visible { opacity: 1; }
        :host(.hw-dark) .engraved { fill: #A8A49A; }
        :host { position: relative; }
        .hw-hsw { position: absolute; inset: 0; margin: 0; z-index: 2; cursor: pointer; touch-action: manipulation;
          -webkit-tap-highlight-color: transparent; }
        .hw-hsw input { position: absolute; width: 1px; height: 1px; margin: 0; visibility: hidden; }
        :host(.hw-dark) .t-hint { fill: rgba(236, 232, 224, 0.5); }
        .hit { cursor: pointer; }
        .grabbable { cursor: grab; }
        .grabbing { cursor: grabbing !important; }
        @media (hover: hover) and (pointer: fine) {
          .hit:hover .hover-rim { stroke-opacity: 0.28; }
        }
        ${this.extraCss()}
      </style>
      <svg class="stage" viewBox="${this.vb.join(' ')}" xmlns="http://www.w3.org/2000/svg" role="group" aria-label="${this.constructor.name}">
        <defs>
          <!-- Realistic 2-tier studio lighting shadows -->
          <filter id="${u}-ao-wide" x="-18%" y="-20%" width="136%" height="165%">
            <feGaussianBlur stdDeviation="11"/>
          </filter>
          <filter id="${u}-ao-tight" x="-12%" y="-12%" width="124%" height="136%">
            <feGaussianBlur stdDeviation="2.4"/>
          </filter>
          <filter id="${u}-part-shadow" x="-22%" y="-22%" width="144%" height="156%">
            <feGaussianBlur stdDeviation="2.6"/>
          </filter>
          <filter id="${u}-led-tight" x="-120%" y="-120%" width="340%" height="340%">
            <feGaussianBlur stdDeviation="2.4"/>
          </filter>

          <!-- Fine procedural anodized bead-blast aluminum surface grain -->
          <filter id="${u}-bead-grain" x="0%" y="0%" width="100%" height="100%">
            <feTurbulence type="fractalNoise" baseFrequency="0.92" numOctaves="2" stitchTiles="stitch" result="n"/>
            <feColorMatrix type="saturate" values="0" in="n" result="g"/>
            <feComposite in="g" in2="SourceAlpha" operator="in"/>
          </filter>

          <!-- Seamless CNC bead-blasted anodized aluminum slab -->
          <linearGradient id="${u}-alu-slab" x1="0.06" y1="0" x2="0.16" y2="1">
            <stop offset="0%" stop-color="#F2F0EB"/>
            <stop offset="38%" stop-color="#E6E4DD"/>
            <stop offset="88%" stop-color="#D8D5CD"/>
            <stop offset="100%" stop-color="#CFCBC2"/>
          </linearGradient>
          <linearGradient id="${u}-alu-chamfer" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#C6C2B9"/>
            <stop offset="100%" stop-color="#A8A399"/>
          </linearGradient>
          <linearGradient id="${u}-alu-spec" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.96"/>
            <stop offset="18%" stop-color="#FFFFFF" stop-opacity="0.34"/>
            <stop offset="84%" stop-color="#8A857C" stop-opacity="0.06"/>
            <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0.38"/>
          </linearGradient>

          <!-- Razor-tight CNC socket recess -->
          <linearGradient id="${u}-socket-floor" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#191B1E"/>
            <stop offset="35%" stop-color="#24272B"/>
            <stop offset="100%" stop-color="#31343A"/>
          </linearGradient>

          <!-- Flush sapphire OLED obsidian glass -->
          <linearGradient id="${u}-oled-glass" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#0B0D10"/>
            <stop offset="52%" stop-color="#12151A"/>
            <stop offset="100%" stop-color="#171B21"/>
          </linearGradient>
          <linearGradient id="${u}-oled-sheen" x1="0" y1="0" x2="0.85" y2="1">
            <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.09"/>
            <stop offset="36%" stop-color="#FFFFFF" stop-opacity="0.015"/>
            <stop offset="37%" stop-color="#FFFFFF" stop-opacity="0"/>
            <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/>
          </linearGradient>

          <!-- Sculpted Matte Charcoal ABS Keycap (OP-1 / Braun ET66 soft-touch matte crown, zero 8-bit banding) -->
          <linearGradient id="${u}-cap-dark" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#383B41"/>
            <stop offset="16%" stop-color="#2E3136"/>
            <stop offset="84%" stop-color="#24262B"/>
            <stop offset="100%" stop-color="#1E2024"/>
          </linearGradient>
          <radialGradient id="${u}-cap-dark-dish" cx="50%" cy="18%" r="86%">
            <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.04"/>
            <stop offset="55%" stop-color="#FFFFFF" stop-opacity="0"/>
            <stop offset="100%" stop-color="#000000" stop-opacity="0.09"/>
          </radialGradient>

          <!-- Sculpted Warm Ivory / Braun Putty Keycap -->
          <linearGradient id="${u}-cap-ivory" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#FCFAF7"/>
            <stop offset="48%" stop-color="#F0EDE6"/>
            <stop offset="100%" stop-color="#E1DDD4"/>
          </linearGradient>
          <linearGradient id="${u}-cap-ivory-down" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#DFDCD4"/>
            <stop offset="35%" stop-color="#E8E5DD"/>
            <stop offset="100%" stop-color="#E2DFD7"/>
          </linearGradient>

          <!-- Sculpted Teenage Engineering International Orange Keycap -->
          <linearGradient id="${u}-cap-orange" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#FF6A26"/>
            <stop offset="28%" stop-color="#FF5005"/>
            <stop offset="86%" stop-color="#E64100"/>
            <stop offset="100%" stop-color="#D13800"/>
          </linearGradient>
          <radialGradient id="${u}-cap-orange-dish" cx="50%" cy="28%" r="65%">
            <stop offset="0%" stop-color="#FFF2E8" stop-opacity="0.22"/>
            <stop offset="58%" stop-color="#FF5005" stop-opacity="0"/>
            <stop offset="100%" stop-color="#7A1D00" stop-opacity="0.22"/>
          </radialGradient>

          <!-- Machined stainless steel / brushed rod sheen -->
          <linearGradient id="${u}-steel-v" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#FFFFFF"/>
            <stop offset="26%" stop-color="#DFE0DC"/>
            <stop offset="62%" stop-color="#A8A7A1"/>
            <stop offset="86%" stop-color="#D7D6D0"/>
            <stop offset="100%" stop-color="#9A9993"/>
          </linearGradient>
          ${this.defs(u)}
        </defs>
        ${this.markup(u)}
        ${this.hintText ? `<text class="t-hint visible" x="${CX}" y="246">${this.hintText}</text>` : ''}
      </svg>
    `;

    this.svg = this.shadowRoot.querySelector('svg.stage');
    this.hintEl = this.shadowRoot.querySelector('.t-hint');
    if (!this.hasAttribute('tabindex')) this.setAttribute('tabindex', '0');
    this.addEventListener('keydown', (e) => this.onKeyDown(e));
    this.setup();
    this._initTheme();
    this._initHaptic();
    this._initScrollSafe();
    this.stepFrame(0.016);
  }

  static get observedAttributes() { return ['theme']; }
  attributeChangedCallback() { if (this.svg) this._applyTheme(); }

  _isDark() {
    const t = this.getAttribute('theme');
    if (t === 'dark') return true;
    if (t === 'light') return false;
    return !!(_darkMQ && _darkMQ.matches);
  }

  _initTheme() {
    this._orig = new WeakMap();   // el -> {attr: value the component asked for}
    this._set = new WeakMap();    // el -> {attr: value we wrote}
    this._mo = new MutationObserver((recs) => {
      for (const r of recs) {
        const el = r.target, a = r.attributeName, v = el.getAttribute(a);
        const mine = this._set.get(el);
        if (mine && mine[a] === v) continue;
        this._tone(el, a, v);
      }
    });
    this._mo.observe(this.svg, { subtree: true, attributes: true, attributeFilter: _ATTRS });
    if (_darkMQ && !this._mqBound) {
      this._mqBound = () => { if (!this.hasAttribute('theme')) this._applyTheme(); };
      _darkMQ.addEventListener ? _darkMQ.addEventListener('change', this._mqBound) : _darkMQ.addListener(this._mqBound);
    }
    this._applyTheme();
  }

  _tone(el, a, v) {
    const o = this._orig.get(el) || {}; o[a] = v; this._orig.set(el, o);
    const out = this._dark ? darkTone(v, el, a) : v;
    if (out !== v) {
      const m = this._set.get(el) || {}; m[a] = out; this._set.set(el, m);
      el.setAttribute(a, out);
    }
  }

  _applyTheme() {
    this._dark = this._isDark();
    this.classList.toggle('hw-dark', this._dark);
    for (const el of this.svg.querySelectorAll('*')) {
      for (const a of _ATTRS) {
        if (!el.hasAttribute(a)) continue;
        const o = this._orig.get(el);
        const base = o && a in o ? o[a] : el.getAttribute(a);
        const m = this._set.get(el) || {};
        const out = this._dark ? darkTone(base, el, a) : base;
        m[a] = out; this._set.set(el, m);
        const oo = o || {}; oo[a] = base; this._orig.set(el, oo);
        if (el.getAttribute(a) !== out) el.setAttribute(a, out);
      }
    }
  }

  disconnectedCallback() {
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = 0;
    if (this._mo) this._mo.disconnect();
    if (this._mqBound && _darkMQ) {
      _darkMQ.removeEventListener ? _darkMQ.removeEventListener('change', this._mqBound) : _darkMQ.removeListener(this._mqBound);
      this._mqBound = null;
    }
  }

  /** Text from an attribute, or the fallback. */
  a(name, fallback) {
    const v = this.getAttribute(name);
    return v == null || v === '' ? fallback : v;
  }

  /* iPhone haptic tick (Pay Tracker Lab): Safari only ticks when a real <input switch> is flipped, so tap controls get a
     see-through label over them holding a tiny hidden switch; a tap on the label flips it. It is a label, not the switch
     itself, so a swipe that starts on it scrolls the page (a full-size switch would take the swipe as a drag of its thumb).
     Each touch is handed on to the part of the control under the finger. */
  _initHaptic() {
    if (!this.hasAttribute('haptic') || !this.shadowRoot.elementsFromPoint) return;
    const box = document.createElement('input');
    box.type = 'checkbox'; box.setAttribute('switch', ''); box.tabIndex = -1;
    const sw = document.createElement('label');
    sw.className = 'hw-hsw'; sw.setAttribute('aria-hidden', 'true');
    sw.appendChild(box);
    this.shadowRoot.appendChild(sw);
    ['input', 'change', 'click'].forEach((k) => box.addEventListener(k, (e) => e.stopPropagation()));
    const pass = (e) => {
      sw.style.pointerEvents = 'none';
      let t = null;
      try { t = this.shadowRoot.elementsFromPoint(e.clientX, e.clientY).find((x) => x !== sw && this.svg.contains(x)); } catch (err) { t = null; }
      sw.style.pointerEvents = '';
      if (!t) return;
      const ev = new PointerEvent(e.type, { bubbles: true, cancelable: true, composed: true, clientX: e.clientX, clientY: e.clientY,
        pointerId: e.pointerId, pointerType: e.pointerType, isPrimary: e.isPrimary, buttons: e.buttons, button: e.button });
      t.dispatchEvent(ev);
    };
    ['pointerdown', 'pointerup', 'pointercancel'].forEach((k) => sw.addEventListener(k, pass));
    sw.addEventListener('pointerleave', (e) => { if (this._lastHit) this._lastHit.dispatchEvent(new PointerEvent('pointerleave', e)); });
    sw.addEventListener('pointerdown', (e) => {
      sw.style.pointerEvents = 'none';
      try { this._lastHit = this.shadowRoot.elementsFromPoint(e.clientX, e.clientY).find((x) => x !== sw && this.svg.contains(x)); } catch (err) {}
      sw.style.pointerEvents = '';
    }, true);
  }

  /* Pay Tracker Lab: now that a swipe over a control scrolls the page, a finger that starts a scroll on a control must not
     work it. Parts marked data-tap (switches, tab keys, ± keys) act when the finger lifts, not when it lands, and nothing
     happens if the page scrolls instead (pointercancel). Keys that act on release just pop back up on a scroll. */
  _initScrollSafe() {
    const root = this.shadowRoot, own = new WeakSet();
    let held = null;
    root.addEventListener('pointerdown', (e) => {
      if (own.has(e) || e.pointerType !== 'touch') return;
      const t = e.composedPath().find((x) => x && x.dataset && x.dataset.tap != null);
      if (!t) return;
      e.stopImmediatePropagation();
      held = { t, id: e.pointerId, init: { bubbles: true, cancelable: true, composed: true, clientX: e.clientX, clientY: e.clientY,
        pointerId: e.pointerId, pointerType: e.pointerType, isPrimary: e.isPrimary, buttons: 1, button: 0 } };
    }, true);
    root.addEventListener('pointerup', (e) => {
      if (!held || own.has(e) || e.pointerId !== held.id) return;
      const h = held; held = null;
      const down = new PointerEvent('pointerdown', h.init); own.add(down); h.t.dispatchEvent(down);
    }, true);
    root.addEventListener('pointercancel', (e) => {
      if (held && e.pointerId === held.id) held = null;
      for (const k of ['pressSpr', 'cmdSpr', 'retSpr', 'minusSpr', 'plusSpr']) if (this[k] && this[k].target > 0) this[k].target = 0;
      this.kick();
    }, true);
  }

  extraCss() { return ''; }
  defs(u) { return ''; }
  markup(u) { return ''; }
  setup() {}
  stepFrame(dt) { return false; }
  play() {}
  reset() {}
  toggle() { this.play(); }
  onKeyDown(e) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      this.play();
    }
  }

  emit(name, detail = {}) {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  q(sel) { return this.shadowRoot.querySelector(sel); }
  qa(sel) { return Array.from(this.shadowRoot.querySelectorAll(sel)); }

  svgPoint(e) {
    const rect = this.svg.getBoundingClientRect();
    const [vx, vy, vw, vh] = this.vb;
    const scale = Math.min(rect.width / vw, rect.height / vh);
    const ox = rect.left + (rect.width - vw * scale) * 0.5;
    const oy = rect.top + (rect.height - vh * scale) * 0.5;
    return { x: vx + (e.clientX - ox) / scale, y: vy + (e.clientY - oy) / scale };
  }

  setHint(text, show = true) {
    if (!this.hintEl) return;
    if (text != null) this.hintEl.textContent = text;
    this.hintEl.classList.toggle('visible', show);
  }

  kick() {
    if (!this._raf) {
      this._lastNow = performance.now();
      this._raf = requestAnimationFrame((now) => this._loop(now));
    }
  }

  _loop(now) {
    this._raf = 0;
    const dt = Math.min(0.033, Math.max(0.001, (now - this._lastNow) / 1000));
    this._lastNow = now;
    this.t += dt;
    if (this.stepFrame(dt)) {
      this._raf = requestAnimationFrame((n) => this._loop(n));
    }
  }
}


{ // ---- toggle ----
// 3. Rocker Toggle (<hw-toggle>) — Braun T3 Precision Faceted Machined Rocker Switch
// Ultra-clean unibody with razor-tight socket, 3D tilted specular plane lighting across a ribbed
// aluminum rocker paddle, and a restrained inlaid International Orange enamel slit.

class HwToggle extends HardwareStageBase {
  constructor() {
    super('Click switch or press Space');
    this.checked = false;
    this.rockSpr = new Spring(0, 360, 24);
    this.ledSpr = new Spring(0, 240, 24);
  }

  defs(u) {
    return `
      <!-- Dynamic 3D faceted rocker lighting (rotates specular peak smoothly across center pivot) -->
      <linearGradient id="${u}-rock-plane" x1="0" y1="0" x2="1" y2="0">
        <stop class="rp-0" offset="0%" stop-color="#C8C4BB"/>
        <stop class="rp-1" offset="48%" stop-color="#E8E6DF"/>
        <stop class="rp-2" offset="52%" stop-color="#EFECE6"/>
        <stop class="rp-3" offset="100%" stop-color="#FAF9F5"/>
      </linearGradient>
    `;
  }

  markup(u) {
    // 5 razor-fine milled tactile grip flutes at center fulcrum
    let flutes = '';
    for (let i = -2; i <= 2; i++) {
      const rx = CX + i * 5.2;
      flutes += `<rect x="${rx - 0.7}" y="119" width="1.4" height="28" rx="0.7" fill="rgba(32,30,26,0.22)"/>`;
      flutes += `<rect x="${rx + 0.7}" y="119" width="0.8" height="28" rx="0.4" fill="rgba(255,255,255,0.68)"/>`;
    }

    return `
      ${unibodyMarkup(u, 90, 86, 240, 94, 16)}

      <!-- Minimal Dieter Rams engraved state marks + single pinpoint LED -->
      <text class="engraved lbl-off" x="114" y="102">${this.a('off', 'OFF')}</text>
      <text class="engraved lbl-on" x="285" y="102" text-anchor="end">${this.a('on', 'ON')}</text>
      ${pinholeLedMarkup(u, 303, 99, 'tog-led', 2.35)}

      <!-- Razor-tight machined socket -->
      ${socketMarkup(u, 112, 110, 196, 52, 10)}

      <!-- Subtle inlaid International Orange enamel edge reveal inside left shadow gap -->
      <rect class="enamel-slit" x="115" y="117" width="4.2" height="38" rx="2.1" fill="#FF5005" opacity="0"/>

      <!-- Interactive Faceted Machined Rocker Paddle -->
      <g class="tog-hit hit">
        <!-- Asymmetric underside shadow shifting cleanly across pivot -->
        <rect class="rock-shadow" x="122" y="115" width="176" height="44" rx="8"
          fill="rgba(10,9,8,0.52)" filter="url(#${u}-part-shadow)"/>

        <g class="rock-body">
          <!-- Exposed machined aluminum side bevel of the raised wing -->
          <rect class="rock-wall" x="118" y="114.5" width="184" height="43" rx="8" fill="#B5B1A7"/>
          <!-- Main tilted anodized top plane -->
          <rect class="rock-face" x="117" y="113" width="186" height="43" rx="8"
            fill="url(#${u}-rock-plane)" stroke="rgba(255,255,255,0.82)" stroke-width="0.9"/>
          <!-- Depressed-side inner shadow gradient veil -->
          <rect class="dep-veil-l" x="117" y="113" width="93" height="43" rx="8" fill="rgba(22,20,16,0.10)" pointer-events="none"/>
          <rect class="dep-veil-r" x="210" y="113" width="93" height="43" rx="8" fill="rgba(22,20,16,0.10)" opacity="0" pointer-events="none"/>
          <!-- Tactile machined grip flutes -->
          <g>${flutes}</g>
          <!-- Minimal geometric I / O engraving -->
          <circle class="sym-o" cx="146" cy="134.5" r="4.8" fill="none" stroke="#4D4B45" stroke-width="1.5"/>
          <line class="sym-i" x1="274" y1="129.5" x2="274" y2="139.5" stroke="#4D4B45" stroke-width="1.8" stroke-linecap="round"/>
          <!-- Subtle anodized surface bevel hairline -->
          <rect class="hover-rim" x="117.5" y="113.5" width="185" height="42" rx="7.5"
            fill="none" stroke="#24221E" stroke-opacity="0.12" stroke-width="0.7"/>
        </g>
      </g>
    `;
  }

  setup() {
    this.hit = this.q('.tog-hit'); this.hit.dataset.tap = '';
    this.rockBody = this.q('.rock-body');
    this.rockWall = this.q('.rock-wall');
    this.rockShadow = this.q('.rock-shadow');
    this.enamelSlit = this.q('.enamel-slit');
    this.veilL = this.q('.dep-veil-l');
    this.veilR = this.q('.dep-veil-r');
    this.rp0 = this.q('.rp-0');
    this.rp3 = this.q('.rp-3');
    this.symI = this.q('.sym-i');
    this.symO = this.q('.sym-o');
    this.lblOn = this.q('.lbl-on');
    this.lblOff = this.q('.lbl-off');
    this.ledEl = this.q('.tog-led');
    this.ledHalo = this.q('.tog-led-halo');

    this.hit.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.setHint(null, false);
      this.setChecked(!this.checked);
    });
  }

  box() { return [84, 80, 252, 108]; }

  setChecked(val, silent = false) {
    this.checked = !!val;
    this.rockSpr.target = this.checked ? 1 : 0;
    this.ledSpr.target = this.checked ? 1 : 0;
    if (!silent) {
      foley.toggleThrow(this.checked);
      this.emit('change', { checked: this.checked });
    }
    this.kick();
  }

  play() {
    this.setHint(null, false);
    this.setChecked(!this.checked);
  }

  reset() {
    this.setChecked(false, true);
  }

  stepFrame(dt) {
    const t = clamp(this.rockSpr.step(dt), -0.1, 1.1);
    const l = clamp(this.ledSpr.step(dt), 0, 1);

    // Subtle physical rocking displacement + shifting bevel wall
    const shiftX = lerp(-2.8, 2.8, t);
    this.rockBody.setAttribute('transform', `translate(${shiftX.toFixed(2)} 0)`);
    this.rockWall.setAttribute('x', (118 + lerp(2.5, -2.5, t)).toFixed(2));
    this.rockShadow.setAttribute('x', (120 + lerp(6, -6, t)).toFixed(2));

    // Dynamic studio light shifting cleanly across the two angled facets
    this.rp0.setAttribute('stop-color', lerpColor('#C9C5BC', '#FCFBF8', clamp(t)));
    this.rp3.setAttribute('stop-color', lerpColor('#FCFBF8', '#C9C5BC', clamp(t)));
    this.veilL.setAttribute('opacity', lerp(1, 0, clamp(t)).toFixed(3));
    this.veilR.setAttribute('opacity', lerp(0, 1, clamp(t)).toFixed(3));

    // Restrained inlaid International Orange enamel slit glows quietly when ON
    this.enamelSlit.setAttribute('opacity', clamp((t - 0.25) / 0.75).toFixed(3));

    this.symI.setAttribute('stroke', lerpColor('#5B5952', '#FF5005', l));
    this.symO.setAttribute('stroke', lerpColor('#35332E', '#8E8B82', l));
    this.lblOn.setAttribute('fill', l > 0.5 ? '#FF5005' : '#7C7971');
    this.lblOff.setAttribute('fill', l > 0.5 ? '#8D8A82' : '#35332E');

    this.ledEl.setAttribute('fill', l > 0.2 ? '#FF540A' : '#33353A');
    this.ledHalo.setAttribute('fill', '#FF540A');
    this.ledHalo.setAttribute('opacity', (l * 0.56).toFixed(3));

    return !this.rockSpr.isSettled() || !this.ledSpr.isSettled();
  }
}

customElements.define('hw-toggle', HwToggle);

}


{ // ---- tabs ----
// 5. Interlocking Tab Bar (<hw-tabs>) — Braun SK4 Seamless 3-Key Radio Bank
// Zero extraneous labels or heavy frames: three flush anodized keys separated by hairline milled seams.
// Latching a key drops it physically into the aluminum deck (revealing top inner-wall cast shadow +
// inlaid orange enamel bar) while spring-popping the previous key back up to crown level.

const TABS = [
  { id: 'design', label: 'Design' },
  { id: 'code',   label: 'Code' },
  { id: 'ship',   label: 'Ship' },
];

class HwTabs extends HardwareStageBase {
  constructor() {
    super('Click any key or use ← / →');
    this.active = 0;
    this.TABS = TABS;
    this.keySprs = [];
    this._seq = 0;
    this._stage = 0;
  }

  defs(u) {
    return `
      <linearGradient id="${u}-latched-top-sh" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#1E1C18" stop-opacity="0.22"/>
        <stop offset="32%" stop-color="#1E1C18" stop-opacity="0.03"/>
        <stop offset="100%" stop-color="#1E1C18" stop-opacity="0"/>
      </linearGradient>
    `;
  }

  box() { return [38, 82, 344, 102]; }

  markup(u) {
    const lab = this.getAttribute('labels');
    if (lab) this.TABS = lab.split('|').map((l, i) => ({ id: String(i), label: l }));
    const n = this.TABS.length;
    this.active = Math.max(0, Math.min(n - 1, Number(this.getAttribute('value')) || 0));
    this.keySprs = this.TABS.map((_, i) => new Spring(i === this.active ? 1 : 0, 400, 23));
    const gap = 3;
    const keyW = (303 - gap * (n - 1)) / n;
    const startX = 58.5;
    const fs = n > 3 ? 11 : 13;

    let keysMarkup = '';
    this.TABS.forEach((tab, i) => {
      const kx = startX + i * (keyW + gap);
      const rL = i === 0 ? 8.5 : 3.5;
      const rR = i === n - 1 ? 8.5 : 3.5;
      // Clean rounded rect (outer corners softer, inner mating seams razor-crisp)
      const pathD = `
        M ${kx + rL} 106
        H ${kx + keyW - rR}
        Q ${kx + keyW} 106 ${kx + keyW} ${106 + rR}
        V ${158 - rR}
        Q ${kx + keyW} 158 ${kx + keyW - rR} 158
        H ${kx + rL}
        Q ${kx} 158 ${kx} ${158 - rL}
        V ${106 + rL}
        Q ${kx} 106 ${kx + rL} 106 Z
      `;
      keysMarkup += `
        <g class="tab-hit hit" data-i="${i}">
          <!-- Key lower machined edge wall (collapses cleanly as key latches down) -->
          <path class="tab-wall" data-i="${i}" d="${pathD}" transform="translate(0 3)" fill="#B5B1A7"/>
          <g class="tab-cap" data-i="${i}">
            <path class="tab-face" data-i="${i}" d="${pathD}" fill="url(#${u}-cap-ivory)"/>
            <!-- Top inner-wall shadow cast by surrounding aluminum frame when latched down -->
            <path class="tab-recess-sh" data-i="${i}" d="${pathD}" fill="url(#${u}-latched-top-sh)" opacity="${i === this.active ? 1 : 0}"/>
            <!-- Top specular bevel (dims when depressed into deck) -->
            <path class="tab-spec hover-rim" data-i="${i}" d="${pathD}" fill="none" stroke="#FFFFFF" stroke-opacity="0.88" stroke-width="0.95"/>
            <!-- Minimal flush-inlaid International Orange enamel indicator hairline -->
            <rect class="tab-pip" data-i="${i}" x="${(kx + keyW / 2 - 12).toFixed(1)}" y="114.5" width="24" height="2.4" rx="1.2"
              fill="#FF5005" opacity="${i === this.active ? 1 : 0}"/>
            <text class="tab-lbl" data-i="${i}" x="${(kx + keyW / 2).toFixed(1)}" y="139" text-anchor="middle"
              font-size="${fs}" font-weight="580" letter-spacing="-0.01em" fill="#2A2925">${tab.label}</text>
          </g>
        </g>
      `;
    });

    return `
      ${unibodyMarkup(u, 44, 88, 332, 88, 16)}

      <!-- Single seamless milled precision pocket for all 3 interlocking keys -->
      ${socketMarkup(u, 55.5, 103.5, 309, 59, 10.5)}

      ${keysMarkup}
    `;
  }

  setup() {
    this.hits = this.qa('.tab-hit'); this.hits.forEach((h) => { h.dataset.tap = ''; });
    this.caps = this.qa('.tab-cap');
    this.faces = this.qa('.tab-face');
    this.recessShs = this.qa('.tab-recess-sh');
    this.specs = this.qa('.tab-spec');
    this.pips = this.qa('.tab-pip');
    this.lbls = this.qa('.tab-lbl');

    this.hits.forEach((el) => {
      const idx = Number(el.dataset.i);
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this._seq = 0;
        this.setHint(null, false);
        this.select(idx);
      });
    });
  }

  onKeyDown(e) {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      this.select((this.active + 1) % this.TABS.length);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      this.select((this.active + this.TABS.length - 1) % this.TABS.length);
    } else {
      super.onKeyDown(e);
    }
  }

  select(idx, silent = false) {
    if (idx === this.active && !silent) return;
    const prev = this.active;
    this.active = idx;
    this.keySprs.forEach((spr, i) => {
      spr.target = i === idx ? 1 : 0;
      if (i === prev && prev !== idx) spr.impulse(-6.2);
      if (i === idx) spr.impulse(3.8);
    });
    if (!silent) {
      foley.toggleThrow(true);
      this.emit('select', { index: idx, value: this.TABS[idx].id, label: this.TABS[idx].label });
    }
    this.kick();
  }

  play() {
    this.setHint(null, false);
    this.select(0, true);
    this.keySprs.forEach((s, i) => s.snap(i === 0 ? 1 : 0));
    this._seq = 0.001;
    this._stage = 0;
    this.kick();
  }

  reset() {
    this._seq = 0;
    this._stage = 0;
    this.select(0, true);
  }

  stepFrame(dt) {
    if (this._seq > 0) {
      this._seq += dt;
      if (this._stage === 0 && this._seq >= 0.14) {
        this._stage = 1;
        this.select(1);
      } else if (this._stage === 1 && this._seq >= 0.7) {
        this._stage = 2;
        this.select(2);
      } else if (this._stage === 2 && this._seq >= 1.25) {
        this._seq = 0;
      }
    }

    let moving = this._seq > 0;
    this.keySprs.forEach((spr, i) => {
      const p = clamp(spr.step(dt), -0.2, 1.18);
      if (!spr.isSettled()) moving = true;

      // Latched key physically drops +3px down into the CNC aluminum frame
      const dy = p * 3.0;
      this.caps[i].setAttribute('transform', `translate(0 ${dy.toFixed(2)})`);
      this.faces[i].setAttribute('fill', p > 0.5 ? `url(#${this.uid}-cap-ivory-down)` : `url(#${this.uid}-cap-ivory)`);
      this.recessShs[i].setAttribute('opacity', clamp(p).toFixed(3));
      this.specs[i].setAttribute('stroke-opacity', lerp(0.92, 0.22, clamp(p)).toFixed(3));
      this.pips[i].setAttribute('opacity', clamp(p).toFixed(3));
      this.lbls[i].setAttribute('fill', p > 0.5 ? '#1D1C19' : '#6A6760');
    });

    return moving;
  }
}

customElements.define('hw-tabs', HwTabs);

}


{ // ---- upload ----
// 7. Slot-Load Upload (<hw-upload>) — Minimalist Matte-Ceramic File Tile + Illuminated Intake Slit
// Pure Dieter Rams slot-loader: sleek chamfered ceramic file card glides down into a razor-thin
// top aluminum intake slit with warm optical lip glow, driving 10 pinpoint laser-drilled LEDs.

class HwUpload extends HardwareStageBase {
  constructor() {
    super('Click Upload to feed file');
    this.state = 'idle'; // idle | loading | done
    this.pressSpr = new Spring(0, 560, 32);
    this.cardSpr = new Spring(0, 185, 23);
    this.prog = 0;
    this.ledSpr = new Spring(0, 240, 24);
    this._seq = 0;
    this._stage = 0;
    this._lastTick = -1;
  }

  defs(u) {
    return `
      <!-- Clip ending cleanly at center of top intake slit (y=108.5) -->
      <clipPath id="${u}-slot-clip">
        <rect x="112" y="18" width="196" height="90.5"/>
      </clipPath>
      <linearGradient id="${u}-tile-face" x1="0" y1="0" x2="0.15" y2="1">
        <stop offset="0%" stop-color="#FFFFFF"/>
        <stop offset="62%" stop-color="#F5F3EE"/>
        <stop offset="100%" stop-color="#E7E3DA"/>
      </linearGradient>
    `;
  }

  markup(u) {
    // 10 crisp laser-drilled pinpoint LED progress dots
    let dots = '';
    for (let i = 0; i < 10; i++) {
      const dx = 207 + i * 13.6;
      dots += `
        <circle cx="${dx.toFixed(1)}" cy="152.5" r="2.6" fill="rgba(255,255,255,0.78)"/>
        <circle cx="${dx.toFixed(1)}" cy="152" r="2.5" fill="rgba(24,22,18,0.42)"/>
        <circle class="u-led" data-i="${i}" cx="${dx.toFixed(1)}" cy="152" r="2.05" fill="#3B3D42"/>
      `;
    }

    return `
      ${unibodyMarkup(u, 60, 96, 300, 100, 16)}

      <!-- Precision milled horizontal top intake slit with chamfer catchlight -->
      <rect x="136" y="105.8" width="148" height="6.4" rx="3.2" fill="none" stroke="rgba(255,255,255,0.85)" stroke-width="0.95" transform="translate(0 0.9)"/>
      <rect x="136" y="105.5" width="148" height="6" rx="3" fill="#17191D" stroke="rgba(16,15,13,0.48)" stroke-width="0.8"/>
      <!-- Warm optical lip scanner glow inside slot while reading file -->
      <line class="slot-glow" x1="144" y1="108.5" x2="276" y2="108.5" stroke="#FF5810" stroke-width="2" stroke-linecap="round" opacity="0" filter="url(#${u}-led-tight)"/>

      <!-- Minimalist matte-ceramic chamfered file card gliding cleanly into slit -->
      <g clip-path="url(#${u}-slot-clip)">
        <g class="file-card" transform="translate(0 0)">
          <path d="M148 44 H258 L272 58 V109 H148 Z" fill="rgba(22,20,16,0.14)" transform="translate(1.5 4)" filter="url(#${u}-part-shadow)"/>
          <path d="M148 44 H258 L272 58 V109 H148 Z" fill="url(#${u}-tile-face)" stroke="rgba(28,26,22,0.16)" stroke-width="0.8"/>
          <!-- Delicate top-left ceramic highlight & subtle chamfer fold -->
          <path d="M258 44 V58 H272" fill="none" stroke="rgba(28,26,22,0.12)" stroke-width="0.8"/>
          <!-- Minimalist International Orange registration edge -->
          <rect x="148.5" y="44.5" width="3.2" height="64" fill="#FF5005"/>
          <text x="163" y="74" font-size="11.5" font-weight="600" letter-spacing="-0.01em" fill="#23221E" class="up-file">${this.a('file', 'report.pdf')}</text>
          <text class="mono" x="163" y="88" font-size="8.5" font-weight="500" fill="#827E75" class="up-size">${this.a('size', '2.4 MB')}</text>
        </g>
      </g>

      <!-- Left: Tight CNC socket & sculpted UPLOAD keycap -->
      ${socketMarkup(u, 78, 124, 108, 54, 10)}
      <g class="up-hit hit">
        <rect x="80" y="128.5" width="104" height="47.5" rx="8.5" fill="#121417"/>
        <g class="up-cap">
          <rect x="80" y="125.5" width="104" height="47.5" rx="8.5" fill="url(#${u}-cap-dark)"/>
          <rect x="80" y="125.5" width="104" height="47.5" rx="8.5" fill="url(#${u}-cap-dark-dish)"/>
          <rect class="hover-rim" x="80.5" y="126" width="103" height="46.5" rx="8"
            fill="none" stroke="#FFFFFF" stroke-opacity="0.14" stroke-width="0.85"/>
          <path class="up-icon" d="M103 152.5 V145 M99.8 148 L103 144.8 L106.2 148" fill="none" stroke="#FF5810" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"/>
          <text class="up-lbl" x="139" y="153.5" text-anchor="middle" font-size="11.5" font-weight="600" letter-spacing="0.09em" fill="#F2F1EC">${this.a('key', 'UPLOAD')}</text>
        </g>
        <rect class="up-inshadow" x="80" y="125.5" width="104" height="8" rx="4" fill="#0A0B0D" opacity="0" pointer-events="none"/>
      </g>

      <!-- Right: Minimalist status readout + 10 pinpoint LEDs -->
      <text class="engraved up-status" x="204" y="137">READY</text>
      ${pinholeLedMarkup(u, 333, 134, 'up-led', 2.35)}
      <g>${dots}</g>
      <text class="mono up-pct" x="204" y="172.5" font-size="9.5" font-weight="550" fill="#77736A">0% · idle</text>
    `;
  }

  setup() {
    this.hit = this.q('.up-hit');
    this.upCap = this.q('.up-cap');
    this.upInShadow = this.q('.up-inshadow');
    this.upLbl = this.q('.up-lbl');
    this.upIcon = this.q('.up-icon');
    this.fileCard = this.q('.file-card');
    this.slotGlow = this.q('.slot-glow');
    this.statusEl = this.q('.up-status');
    this.pctEl = this.q('.up-pct');
    this.ledEl = this.q('.up-led');
    this.ledHalo = this.q('.up-led-halo');
    this.leds = this.qa('.u-led');

    this.hit.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.setHint(null, false);
      this.pressSpr.target = 1;
      foley.domeDown();
      this.kick();
    });

    this.hit.addEventListener('pointerup', () => {
      if (this.pressSpr.target > 0.5) {
        this.pressSpr.target = 0;
        foley.domeUp();
        if (this.state === 'done') {
          this.reset();
          foley.latchSlide();
        } else if (this.state === 'idle') {
          if (this.hasAttribute('pick')) this.emit('pick', {});
          else this._startLoad();
        }
        this.kick();
      }
    });
  }

  box() { return [52, 38, 316, 166]; }

  _fileName() { return this._fname || this.a('file', 'report.pdf'); }

  /** pick mode: show this file going in and wait for finish() */
  feed(name, size) {
    this._fname = name || this._fileName();
    const f = this.q('.up-file'), z = this.q('.up-size');
    if (f) f.textContent = this._fname.length > 16 ? this._fname.slice(0, 15) + '…' : this._fname;
    if (z) z.textContent = size || '';
    this._finished = false; this._doneText = '';
    this._fedAt = performance.now();
    this._startLoad();
  }

  finish(text) { this._doneText = text || ''; this._finished = true; this.kick(); }

  _startLoad() {
    this.state = 'loading';
    this.prog = 0;
    this._lastTick = -1;
    this.cardSpr.target = 1;
    this.statusEl.textContent = this.a('busy', 'SYNCING');
    this.upLbl.textContent = this.a('busykey', 'SYNC');
    foley.latchSlide();
    this.kick();
  }

  play() {
    this.setHint(null, false);
    this.state = 'idle';
    this.prog = 0;
    this._lastTick = -1;
    this.cardSpr.snap(0);
    this.ledSpr.snap(0);
    this.pressSpr.snap(0);
    this.statusEl.textContent = 'READY';
    this.upLbl.textContent = this.a('key', 'UPLOAD');
    this.upIcon.setAttribute('stroke', '#FF5810');
    this.pctEl.textContent = '0% · idle';
    this._seq = 0.001;
    this._stage = 0;
    this.kick();
  }

  reset() {
    this._seq = 0;
    this._stage = 0;
    this.state = 'idle';
    this.prog = 0;
    this._lastTick = -1;
    this.pressSpr.target = 0;
    this.cardSpr.target = 0;
    this.ledSpr.target = 0;
    this.statusEl.textContent = 'READY';
    this.upLbl.textContent = this.a('key', 'UPLOAD');
    this.upIcon.setAttribute('stroke', '#FF5810');
    this.pctEl.textContent = '0% · idle';
    this.kick();
  }

  stepFrame(dt) {
    if (this._seq > 0) {
      this._seq += dt;
      if (this._stage === 0 && this._seq >= 0.04) {
        this._stage = 1;
        this.pressSpr.target = 1;
        foley.domeDown();
      } else if (this._stage === 1 && this._seq >= 0.22) {
        this._stage = 2;
        this.pressSpr.target = 0;
        foley.domeUp();
        this._startLoad();
        this._seq = 0;
      }
    }

    if (this.state === 'loading') {
      // pick mode: the bar waits at 90% until the app says the file is read (finish), or gives up after 30 s
      const cap = this.hasAttribute('pick') && !this._finished ? 0.9 : 1;
      this.prog = clamp(this.prog + dt / 1.0, 0, cap);
      if (cap < 1 && this._fedAt && performance.now() - this._fedAt > 30000) { this.reset(); return false; }
      const tick = Math.floor(this.prog * 10);
      if (tick > this._lastTick && tick > 0 && tick < 10) {
        this._lastTick = tick;
        foley.detentTick(tick);
      }
      const pct = Math.round(this.prog * 100);
      this.pctEl.textContent = `${pct}% · ${this._fileName()}`;
      if (this.prog >= 1) {
        this.state = 'done';
        this.ledSpr.target = 1;
        this.statusEl.textContent = this._doneText || this.a('done', 'STORED');
        this.upLbl.textContent = this.a('donekey', 'EJECT');
        this.upIcon.setAttribute('stroke', '#20C967');
        this.pctEl.textContent = `100% · ${this._fileName()}`;
        foley.piezoConfirm();
        this.emit('upload', { file: this._fileName(), complete: true });
      }
    }

    const p = clamp(this.pressSpr.step(dt), -0.08, 1.12);
    const c = clamp(this.cardSpr.step(dt), -0.04, 1.06);
    const l = clamp(this.ledSpr.step(dt), 0, 1);

    const dy = p * 3.0;
    const sc = lerp(1, 0.985, clamp(p));
    this.upCap.setAttribute('transform', `translate(132 ${(149 + dy).toFixed(2)}) scale(${sc.toFixed(4)}) translate(-132 -149)`);
    this.upInShadow.setAttribute('opacity', (clamp(p) * 0.36).toFixed(3));

    // File tile feeds smoothly down into slit (+66px)
    this.fileCard.setAttribute('transform', `translate(0 ${(c * 66).toFixed(2)})`);
    this.slotGlow.setAttribute('opacity', (this.state === 'loading' ? 0.72 : (this.state === 'done' ? 0 : 0)).toFixed(2));

    const lit = this.state === 'done' ? 10 : Math.round(this.prog * 10);
    for (let i = 0; i < this.leds.length; i++) {
      let col = '#3B3D42';
      if (i < lit) {
        col = this.state === 'done' ? '#1FC465' : '#FF5810';
      }
      this.leds[i].setAttribute('fill', col);
    }

    const ledCol = this.state === 'done' ? '#20C967' : (this.state === 'loading' ? '#FF5810' : '#33353A');
    this.ledEl.setAttribute('fill', ledCol);
    this.ledHalo.setAttribute('fill', ledCol);
    this.ledHalo.setAttribute('opacity', (this.state === 'done' ? l * 0.56 : (this.state === 'loading' ? 0.42 : 0)).toFixed(3));

    return (
      this._seq > 0 ||
      this.state === 'loading' ||
      !this.pressSpr.isSettled() ||
      !this.cardSpr.isSettled() ||
      !this.ledSpr.isSettled()
    );
  }
}

customElements.define('hw-upload', HwUpload);

}


{ // ---- hold ----
// 8. Hold-to-Delete (<hw-hold>) — Deep-Travel Charcoal Key + Flush Nagra/Braun Sapphire Galvanometer
// Zero heavy black plastic framing: flush precision aluminum bezel, archival off-white dial plate,
// razor-fine 0.6px hairline ticks, counterweighted orange pointer with moving cast shadow.

const GAUGE_CX = 278;
const GAUGE_CY = 160;
const NEEDLE_LEN = 46;

class HwHold extends HardwareStageBase {
  constructor() {
    super('Press & hold key to confirm');
    this.holding = false;
    this.deleted = false;
    this.prog = 0;
    this.pressSpr = new Spring(0, 500, 30);
    this.needleSpr = new Spring(0, 150, 17);
    this.ledSpr = new Spring(0, 240, 24);
    this._lastClickBucket = 0;
  }

  defs(u) {
    return `
      <linearGradient id="${u}-dial-paper" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#E7E3DA"/>
        <stop offset="16%" stop-color="#F8F6F0"/>
        <stop offset="100%" stop-color="#F1EDE5"/>
      </linearGradient>
      <clipPath id="${u}-gauge-clip">
        <rect x="210" y="96" width="136" height="72" rx="9"/>
      </clipPath>
    `;
  }

  markup(u) {
    // Razor-fine 0.6px calibrated hairline scale ticks (-50° .. +50°)
    let scaleTicks = '';
    for (let i = 0; i <= 20; i++) {
      const deg = -50 + (i / 20) * 100;
      const rad = (deg - 90) * (Math.PI / 180);
      const major = i % 5 === 0;
      const danger = i >= 15;
      const r1 = major ? 41.5 : 44.5;
      const r2 = 49.5;
      const x1 = GAUGE_CX + Math.cos(rad) * r1;
      const y1 = GAUGE_CY + Math.sin(rad) * r1;
      const x2 = GAUGE_CX + Math.cos(rad) * r2;
      const y2 = GAUGE_CY + Math.sin(rad) * r2;
      scaleTicks += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"
        stroke="${danger ? '#E63D00' : (major ? '#34322E' : '#969188')}" stroke-width="${major ? 1.0 : 0.6}" stroke-linecap="round"/>`;
    }

    const arcPt = (deg, r) => {
      const rad = (deg - 90) * (Math.PI / 180);
      return `${(GAUGE_CX + Math.cos(rad) * r).toFixed(1)} ${(GAUGE_CY + Math.sin(rad) * r).toFixed(1)}`;
    };

    return `
      ${unibodyMarkup(u, 54, 80, 312, 104, 16)}

      <!-- Left: Tight CNC socket & sculpted deep-travel charcoal HOLD key -->
      ${socketMarkup(u, 74, 96, 120, 72, 11)}
      <g class="hold-hit hit">
        <rect x="76" y="101.5" width="116" height="63.5" rx="9.5" fill="#111316"/>
        <g class="h-cap">
          <rect x="76" y="98" width="116" height="63.5" rx="9.5" fill="url(#${u}-cap-dark)"/>
          <rect x="76" y="98" width="116" height="63.5" rx="9.5" fill="url(#${u}-cap-dark-dish)"/>
          <rect class="hover-rim" x="76.5" y="98.5" width="115" height="62.5" rx="9"
            fill="none" stroke="#FFFFFF" stroke-opacity="0.14" stroke-width="0.85"/>
          <!-- Restrained inlaid International Orange warning hairline -->
          <rect x="114" y="107" width="40" height="2.4" rx="1.2" fill="#FF5005"/>
          <text class="h-lbl" x="134" y="133" text-anchor="middle" font-size="13" font-weight="650" letter-spacing="0.08em" fill="#F4F3EE">${this.a('label', 'HOLD')}</text>
          <text class="h-sub" x="134" y="147.5" text-anchor="middle" font-size="9" font-weight="500" letter-spacing="0.02em" fill="#8C919B">${this.a('sub', 'to delete')}</text>
        </g>
        <rect class="h-inshadow" x="76" y="98" width="116" height="9" rx="4.5" fill="#090A0C" opacity="0" pointer-events="none"/>
      </g>

      <!-- Pinpoint laser-drilled LED subtly tucked above divider -->
      ${pinholeLedMarkup(u, 202, 99, 'hold-led', 2.25)}

      <!-- Right: Flush Braun/Nagra Sapphire-Glass Galvanometer Meter -->
      <rect x="209.5" y="96.8" width="137" height="72.5" rx="9.5" fill="none" stroke="rgba(255,255,255,0.86)" stroke-width="1"/>
      <rect x="210" y="96" width="136" height="72" rx="9" fill="#232529"/>

      <g clip-path="url(#${u}-gauge-clip)">
        <!-- Warm archival dial paper -->
        <rect x="210" y="96" width="136" height="72" rx="9" fill="url(#${u}-dial-paper)"/>
        <!-- Subtle recessed bezel shadow along top & sides -->
        <rect x="210.5" y="96.5" width="135" height="71" rx="8.5" fill="none" stroke="rgba(22,20,16,0.28)" stroke-width="1.4"/>

        <!-- Calibrated hair-arc & International Orange danger zone -->
        <path d="M ${arcPt(-50, 45.5)} A 45.5 45.5 0 0 1 ${arcPt(50, 45.5)}" fill="none" stroke="#CCC7BC" stroke-width="0.9"/>
        <path d="M ${arcPt(25, 47)} A 47 47 0 0 1 ${arcPt(50, 47)}" fill="none" stroke="#FF5005" stroke-width="3.2" stroke-linecap="round"/>

        <!-- Precision hairline ticks + uncluttered inner numerals -->
        <g>${scaleTicks}</g>
        <text class="mono" x="242" y="148.5" font-size="7" font-weight="600" fill="#7D786F">0</text>
        <text class="mono" x="278" y="131" text-anchor="middle" font-size="7" font-weight="600" fill="#7D786F">50</text>
        <text class="mono" x="316" y="148.5" text-anchor="end" font-size="7" font-weight="700" fill="#E63D00">100</text>

        <!-- Moving soft cast shadow of the needle onto paper plate -->
        <g class="needle-shadow" transform="translate(${GAUGE_CX + 1.8} ${GAUGE_CY + 2}) rotate(-50)">
          <line x1="0" y1="6" x2="0" y2="${-NEEDLE_LEN}" stroke="rgba(28,24,18,0.18)" stroke-width="1.9" stroke-linecap="round"/>
        </g>

        <!-- Tapered counterweighted precision galvanometer needle -->
        <g class="needle" transform="translate(${GAUGE_CX} ${GAUGE_CY}) rotate(-50)">
          <polygon points="-1.25,7 1.25,7 0.45,${-NEEDLE_LEN} -0.45,${-NEEDLE_LEN}" fill="#E63B00"/>
        </g>

        <!-- Brushed steel jewel pivot cap -->
        <circle cx="${GAUGE_CX}" cy="${GAUGE_CY}" r="6.5" fill="#232528"/>
        <circle cx="${GAUGE_CX}" cy="${GAUGE_CY}" r="4.2" fill="url(#${u}-steel-v)"/>
        <circle cx="${GAUGE_CX}" cy="${GAUGE_CY}" r="1.4" fill="#4C4A45"/>

        <!-- Anti-reflective flush sapphire sheen -->
        <rect x="210" y="96" width="136" height="72" rx="9" fill="url(#${u}-oled-sheen)" pointer-events="none"/>
      </g>
    `;
  }

  setup() {
    this.hit = this.q('.hold-hit');
    this.cap = this.q('.h-cap');
    this.inShadow = this.q('.h-inshadow');
    this.lbl = this.q('.h-lbl');
    this.sub = this.q('.h-sub');
    this.needle = this.q('.needle');
    this.needleShadow = this.q('.needle-shadow');
    this.ledEl = this.q('.hold-led');
    this.ledHalo = this.q('.hold-led-halo');

    const startHold = (e) => {
      e.preventDefault();
      this.setHint(null, false);
      if (this.deleted) {
        this.reset();
        return;
      }
      this.holding = true;
      this.pressSpr.target = 1;
      foley.domeDown();
      this.kick();
    };
    const endHold = () => {
      if (!this.holding) return;
      this.holding = false;
      this.pressSpr.target = 0;
      foley.domeUp();
      this.kick();
    };

    this.hit.addEventListener('pointerdown', startHold);
    this.hit.addEventListener('pointerup', endHold);
    this.hit.addEventListener('pointerleave', endHold);
    this.hit.addEventListener('pointercancel', endHold);
  }

  box() { return [46, 72, 328, 122]; }

  play() {
    this.setHint(null, false);
    this.deleted = false;
    this.prog = 0;
    this._lastClickBucket = 0;
    this.needleSpr.snap(0);
    this.ledSpr.snap(0);
    this.pressSpr.snap(0);
    this.lbl.textContent = this.a('label', 'HOLD');
    this.sub.textContent = this.a('sub', 'to delete');
    this.holding = true;
    this.pressSpr.target = 1;
    foley.domeDown();
    this.kick();
  }

  reset() {
    this.holding = false;
    this.deleted = false;
    this.prog = 0;
    this._lastClickBucket = 0;
    this.pressSpr.target = 0;
    this.needleSpr.target = 0;
    this.ledSpr.target = 0;
    this.lbl.textContent = this.a('label', 'HOLD');
    this.sub.textContent = this.a('sub', 'to delete');
    this.kick();
  }

  stepFrame(dt) {
    if (this.holding && !this.deleted) {
      this.prog = clamp(this.prog + dt / 1.0, 0, 1);
      this.needleSpr.target = this.prog;
      const bucket = Math.floor(this.prog * 10);
      if (bucket > this._lastClickBucket) {
        this._lastClickBucket = bucket;
        foley.tensionClick(this.prog);
      }
      if (this.prog >= 1) {
        this.deleted = true;
        this.holding = false;
        this.pressSpr.target = 0;
        this.ledSpr.target = 1;
        this.needleSpr.impulse(1.65);
        this.lbl.textContent = this.a('done', 'DELETED');
        this.sub.textContent = this.a('donesub', 'click to reset');
        foley.toggleThrow(true);
        foley.piezoAlert();
        this.emit('delete', { confirmed: true });
      }
    } else if (!this.deleted && this.prog > 0) {
      this.prog = clamp(this.prog - dt * 2.4, 0, 1);
      this.needleSpr.target = this.prog;
      this._lastClickBucket = Math.floor(this.prog * 10);
    }

    const p = clamp(this.pressSpr.step(dt), -0.08, 1.12);
    const n = clamp(this.needleSpr.step(dt), -0.05, 1.07);
    const l = clamp(this.ledSpr.step(dt), 0, 1);

    const dy = p * 3.6;
    const sc = lerp(1, 0.984, clamp(p));
    this.cap.setAttribute('transform', `translate(134 ${(130 + dy).toFixed(2)}) scale(${sc.toFixed(4)}) translate(-134 -130)`);
    this.inShadow.setAttribute('opacity', (clamp(p) * 0.42).toFixed(3));

    const deg = lerp(-50, 50, n);
    this.needle.setAttribute('transform', `translate(${GAUGE_CX} ${GAUGE_CY}) rotate(${deg.toFixed(2)})`);
    this.needleShadow.setAttribute('transform', `translate(${GAUGE_CX + 1.8} ${GAUGE_CY + 2}) rotate(${deg.toFixed(2)})`);

    const ledCol = this.deleted ? '#FF3D00' : (this.holding ? '#E5A014' : '#33353A');
    this.ledEl.setAttribute('fill', ledCol);
    this.ledHalo.setAttribute('fill', ledCol);
    this.ledHalo.setAttribute('opacity', (this.deleted ? l * 0.65 : (this.holding ? 0.3 + this.prog * 0.3 : 0)).toFixed(3));

    return (
      this.holding ||
      (!this.deleted && this.prog > 0) ||
      !this.pressSpr.isSettled() ||
      !this.needleSpr.isSettled() ||
      !this.ledSpr.isSettled()
    );
  }
}

customElements.define('hw-hold', HwHold);

}


{ // ---- deploy ----
// 2. Flip-Guard Deploy (<hw-deploy>) — Clear Optical Hinged Guard + Sculpted Orange Deploy Key + Flush OLED
// Hinge mounts cleanly at the top chassis edge so the optical polycarbonate hood flips cleanly above the
// unibody without ever touching or overlapping labels.

class HwDeploy extends HardwareStageBase {
  constructor() {
    super('Click guard to arm & deploy');
    this.guardOpen = false;
    this.deployed = false;
    this.guardSpr = new Spring(0, 270, 22);
    this.pressSpr = new Spring(0, 560, 32);
    this.ledSpr = new Spring(0, 240, 24);
    this._seq = 0;
    this._stage = 0;
  }

  defs(u) {
    return `
      <!-- Optical polycarbonate crystal hood with crisp studio softbox reflection streak -->
      <linearGradient id="${u}-hood-glass" x1="0" y1="0" x2="0.88" y2="1">
        <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.54"/>
        <stop offset="28%" stop-color="#F1F3F6" stop-opacity="0.16"/>
        <stop offset="44%" stop-color="#FFFFFF" stop-opacity="0.48"/>
        <stop offset="53%" stop-color="#E4E7EC" stop-opacity="0.12"/>
        <stop offset="100%" stop-color="#C8CDD6" stop-opacity="0.24"/>
      </linearGradient>
      <linearGradient id="${u}-hood-rim" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.95"/>
        <stop offset="50%" stop-color="#DFE3EA" stop-opacity="0.55"/>
        <stop offset="100%" stop-color="#8B909B" stop-opacity="0.55"/>
      </linearGradient>
    `;
  }

  markup(u) {
    return `
      ${unibodyMarkup(u, 60, 84, 300, 102, 16)}

      <!-- Left: Razor-tight CNC socket for International Orange Deploy key -->
      ${socketMarkup(u, 78, 104, 120, 62, 11)}

      <!-- Sculpted International Orange DEPLOY keycap -->
      <g class="orange-key hit">
        <rect x="80" y="109" width="116" height="54.5" rx="9.5" fill="#9E2800"/>
        <g class="dep-cap">
          <rect x="80" y="106" width="116" height="54.5" rx="9.5" fill="url(#${u}-cap-orange)"/>
          <rect x="80" y="106" width="116" height="54.5" rx="9.5" fill="url(#${u}-cap-orange-dish)"/>
          <rect class="hover-rim" x="80.5" y="106.5" width="115" height="53.5" rx="9"
            fill="none" stroke="#FFFFFF" stroke-opacity="0.28" stroke-width="0.9"/>
          <text x="138" y="137.5" text-anchor="middle" font-size="12" font-weight="680" letter-spacing="0.13em" fill="#FFFFFF">${this.a('key', 'DEPLOY')}</text>
        </g>
        <rect class="dep-inshadow" x="80" y="106" width="116" height="8" rx="4" fill="#5A1500" opacity="0" pointer-events="none"/>
      </g>

      <!-- Right: Minimalist status header + Flush Sapphire OLED + Micro-Grille -->
      ${pinholeLedMarkup(u, 217, 98, 'dep-led', 2.35)}
      <text class="engraved dep-state-lbl" x="226" y="100.8">LOCKED</text>

      ${oledFrameMarkup(u, 212, 108, 130, 42, 8)}
      <g>
        <text class="oled-main" x="224" y="127" font-size="12" font-weight="600" letter-spacing="0.01em" fill="#F2B84B">${this.a('idle', 'Standby')}</text>
        <text class="mono oled-sub" x="224" y="141" font-size="9" font-weight="500" fill="#767F8D">${this.a('idlesub', 'v2.4 · prod')}</text>
        <circle class="oled-pip" cx="330" cy="123" r="2.4" fill="#F2B84B"/>
        <rect x="212" y="108" width="130" height="42" rx="8" fill="url(#${u}-oled-sheen)" pointer-events="none"/>
      </g>

      <!-- Clean Braun acoustic micro-perforations -->
      ${microGrilleMarkup(215, 160, 24, 2, 5.4, 0.9)}

      <!-- Dynamic cast shadow of translucent polycarbonate hood -->
      <rect class="guard-cast" x="76" y="106" width="124" height="63" rx="11"
        fill="rgba(22,20,16,0.14)" filter="url(#${u}-part-shadow)" pointer-events="none"/>

      <!-- Precision CNC stainless steel hinge barrel mounted cleanly at top bezel (y=96) -->
      <rect x="102" y="92.5" width="72" height="5.5" rx="2.75" fill="url(#${u}-steel-v)" stroke="rgba(30,28,24,0.28)" stroke-width="0.6"/>
      <line x1="118" y1="92.5" x2="118" y2="98" stroke="rgba(30,28,24,0.28)" stroke-width="0.9"/>
      <line x1="158" y1="92.5" x2="158" y2="98" stroke="rgba(30,28,24,0.28)" stroke-width="0.9"/>

      <!-- Hinged Optical Polycarbonate Guard (pivots cleanly at y=95.5 up ABOVE the chassis!) -->
      <g class="guard-hit hit">
        <g class="guard-leaf" transform="translate(138 95.5)">
          <rect x="-62" y="0" width="124" height="74" rx="11"
            fill="url(#${u}-hood-glass)" stroke="url(#${u}-hood-rim)" stroke-width="1.2"/>
          <!-- Inner optical thickness refraction bevel -->
          <rect x="-59.5" y="2.5" width="119" height="69" rx="9"
            fill="none" stroke="rgba(255,255,255,0.42)" stroke-width="0.65"/>
          <!-- Subtle bottom anodized finger-lift bar -->
          <rect x="-18" y="66.5" width="36" height="3" rx="1.5" fill="rgba(255,255,255,0.85)" stroke="rgba(30,28,24,0.18)" stroke-width="0.5"/>
        </g>
      </g>
    `;
  }

  setup() {
    this.guardHit = this.q('.guard-hit');
    this.keyHit = this.q('.orange-key');
    this.guardLeaf = this.q('.guard-leaf');
    this.guardCast = this.q('.guard-cast');
    this.depCap = this.q('.dep-cap');
    this.depInShadow = this.q('.dep-inshadow');
    this.ledEl = this.q('.dep-led');
    this.ledHalo = this.q('.dep-led-halo');
    this.stateLbl = this.q('.dep-state-lbl');
    this.oledMain = this.q('.oled-main');
    this.oledSub = this.q('.oled-sub');
    this.oledPip = this.q('.oled-pip');

    this.guardHit.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.setHint(null, false);
      this._seq = 0;
      this.guardOpen = !this.guardOpen;
      this.guardSpr.target = this.guardOpen ? 1 : 0;
      foley.guardFlip(this.guardOpen);
      this._updateReadout();
      this.kick();
    });

    this.keyHit.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.setHint(null, false);
      if (!this.guardOpen) {
        this.guardOpen = true;
        this.guardSpr.target = 1;
        foley.guardFlip(true);
        this._updateReadout();
        this.kick();
        return;
      }
      this.pressSpr.target = 1;
      foley.domeDown();
      this.kick();
    });

    this.keyHit.addEventListener('pointerup', () => {
      if (this.pressSpr.target > 0.5) {
        this.pressSpr.target = 0;
        foley.domeUp();
        this.deployed = !this.deployed;
        this.ledSpr.target = this.deployed ? 1 : 0;
        if (this.deployed) {
          foley.piezoConfirm();
          this.emit('deploy', { deployed: true });
        } else {
          this.emit('deploy', { deployed: false });
        }
        this._updateReadout();
        this.kick();
      }
    });
  }

  box() { return [52, 34, 316, 160]; }

  _updateReadout() {
    if (this.deployed) {
      this.stateLbl.textContent = this.a('livetag', 'LIVE');
      this.oledMain.textContent = this.a('done', 'Deployed');
      this.oledMain.setAttribute('fill', '#28D174');
      this.oledSub.textContent = this.a('donesub', '200 ok · 42ms');
      this.oledPip.setAttribute('fill', '#28D174');
    } else if (this.guardOpen) {
      this.stateLbl.textContent = 'ARMED';
      this.oledMain.textContent = this.a('ready', 'Ready');
      this.oledMain.setAttribute('fill', '#FF6520');
      this.oledSub.textContent = this.a('readysub', 'press to ship');
      this.oledPip.setAttribute('fill', '#FF6520');
    } else {
      this.stateLbl.textContent = 'LOCKED';
      this.oledMain.textContent = this.a('idle', 'Standby');
      this.oledMain.setAttribute('fill', '#F2B84B');
      this.oledSub.textContent = this.a('idlesub', 'v2.4 · prod');
      this.oledPip.setAttribute('fill', '#F2B84B');
    }
  }

  play() {
    this.setHint(null, false);
    this.guardOpen = false;
    this.deployed = false;
    this.guardSpr.snap(0);
    this.pressSpr.snap(0);
    this.ledSpr.snap(0);
    this._updateReadout();
    this._seq = 0.001;
    this._stage = 0;
    this.kick();
  }

  reset() {
    this._seq = 0;
    this._stage = 0;
    this.guardOpen = false;
    this.deployed = false;
    this.guardSpr.target = 0;
    this.pressSpr.target = 0;
    this.ledSpr.target = 0;
    this._updateReadout();
    this.kick();
  }

  stepFrame(dt) {
    if (this._seq > 0) {
      this._seq += dt;
      if (this._stage === 0 && this._seq >= 0.04) {
        this._stage = 1;
        this.guardOpen = true;
        this.guardSpr.target = 1;
        foley.guardFlip(true);
        this._updateReadout();
      } else if (this._stage === 1 && this._seq >= 0.46) {
        this._stage = 2;
        this.pressSpr.target = 1;
        foley.domeDown();
      } else if (this._stage === 2 && this._seq >= 0.65) {
        this._stage = 3;
        this.pressSpr.target = 0;
        foley.domeUp();
        this.deployed = true;
        this.ledSpr.target = 1;
        foley.piezoConfirm();
        this._updateReadout();
        this.emit('deploy', { deployed: true });
      } else if (this._stage === 3 && this._seq >= 1.1) {
        this._seq = 0;
      }
    }

    const g = clamp(this.guardSpr.step(dt), -0.05, 1.12);
    const p = clamp(this.pressSpr.step(dt), -0.08, 1.12);
    const l = clamp(this.ledSpr.step(dt), 0, 1);

    // Clean orthographic hinge swing (0° closed -> 114° open above chassis bezel)
    const rad = g * (114 * Math.PI / 180);
    const sy = Math.cos(rad);
    const safeSy = Math.abs(sy) < 0.06 ? (sy >= 0 ? 0.06 : -0.06) : sy;
    this.guardLeaf.setAttribute('transform', `translate(138 95.5) scale(1 ${safeSy.toFixed(3)})`);
    this.guardLeaf.setAttribute('opacity', lerp(0.98, 0.86, clamp(g)).toFixed(3));

    // Cast shadow fades cleanly as polycarbonate cover lifts upright into studio air
    this.guardCast.setAttribute('y', (106 - clamp(g) * 52).toFixed(1));
    this.guardCast.setAttribute('height', lerp(63, 20, clamp(g)).toFixed(1));
    this.guardCast.setAttribute('opacity', lerp(0.9, 0.06, clamp(g)).toFixed(3));

    // Orange key plunge into tight CNC socket
    const dy = p * 3.0;
    const sc = lerp(1, 0.985, clamp(p));
    this.depCap.setAttribute('transform', `translate(138 ${(133 + dy).toFixed(2)}) scale(${sc.toFixed(4)}) translate(-138 -133)`);
    this.depInShadow.setAttribute('opacity', (clamp(p) * 0.34).toFixed(3));

    const ledCol = l > 0.3 ? '#20C967' : (this.guardOpen ? '#FF5005' : '#D49A1A');
    this.ledEl.setAttribute('fill', ledCol);
    this.ledHalo.setAttribute('fill', ledCol);
    this.ledHalo.setAttribute('opacity', (l > 0.3 ? l * 0.56 : (this.guardOpen ? 0.32 : 0.06)).toFixed(3));

    return (
      this._seq > 0 ||
      !this.guardSpr.isSettled() ||
      !this.pressSpr.isSettled() ||
      !this.ledSpr.isSettled()
    );
  }
}

customElements.define('hw-deploy', HwDeploy);

}


{ // ---- stepper ----
// 4. Detent Value Control (<hw-stepper>) — Leica/TX-6 CNC Knurled Encoder + Anisotropic Crown + Flush OLED
// Light-locked anisotropic brushed aluminum crown, 48-tooth precision knurl rim, sculpted concave
// orange finger dimple with inner shadow, flush OLED readout, and concave micro-keys.

const MIN_VAL = 20;
const MAX_VAL = 200;
const STEP = 5;
const DIAL_CX = 130;
const DIAL_CY = 132;

class HwStepper extends HardwareStageBase {
  constructor() {
    super('Drag dial or click − / +');
    this.value = 100;
    this.valSpr = new Spring(100, 290, 25);
    this.minusSpr = new Spring(0, 560, 32);
    this.plusSpr = new Spring(0, 560, 32);
    this._pid = null;
    this._lastStep = 100;
    this._seq = 0;
    this._autoStart = 100;
    this._autoEnd = 165;
  }

  defs(u) {
    return `
      <!-- Studio light-locked radial crown gradient (never rotates with dimple!) -->
      <radialGradient id="${u}-crown-base" cx="34%" cy="28%" r="72%">
        <stop offset="0%" stop-color="#FFFFFF"/>
        <stop offset="46%" stop-color="#E7E5DE"/>
        <stop offset="86%" stop-color="#D1CEC5"/>
        <stop offset="100%" stop-color="#C2BFB6"/>
      </radialGradient>
      <!-- Sculpted concave finger dimple radial shadow -->
      <radialGradient id="${u}-dimple-fill" cx="62%" cy="66%" r="65%">
        <stop offset="0%" stop-color="#FF7633"/>
        <stop offset="56%" stop-color="#FF5005"/>
        <stop offset="100%" stop-color="#BA2E00"/>
      </radialGradient>
      <!-- Light-locked directional cylinder rim shade -->
      <linearGradient id="${u}-rim-light" x1="0.15" y1="0" x2="0.85" y2="1">
        <stop offset="0%" stop-color="#F6F5F1"/>
        <stop offset="48%" stop-color="#CBC8BF"/>
        <stop offset="100%" stop-color="#9A968C"/>
      </linearGradient>
    `;
  }

  box() { return [48, 72, 324, 122]; }

  _fmt(v) {
    const u = this.a('unit', '%');
    if (u === 'hm') { const m = Math.round(v); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; }
    return u === '%' ? `${v}%` : `${v} ${u}`;
  }

  markup(u) {
    this.minV = Number(this.a('min', 20)); this.maxV = Number(this.a('max', 200)); this.stepV = Number(this.a('step', 5)) || 1;
    const v0 = clamp(Number(this.a('value', 100)), this.minV, this.maxV);
    this.value = v0; this.valSpr.snap(v0); this._lastStep = v0;
    // 25 hair-thin precision radial graduation ticks
    let ticks = '';
    for (let i = 0; i <= 24; i++) {
      const a = (-225 + (i / 24) * 270) * (Math.PI / 180);
      const major = i % 6 === 0;
      const r1 = major ? 42.5 : 44;
      const r2 = 47;
      const x1 = DIAL_CX + Math.cos(a) * r1;
      const y1 = DIAL_CY + Math.sin(a) * r1;
      const x2 = DIAL_CX + Math.cos(a) * r2;
      const y2 = DIAL_CY + Math.sin(a) * r2;
      ticks += `<line class="d-tick" data-i="${i}" x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"
        stroke="${major ? '#55534D' : '#AAA69D'}" stroke-width="${major ? 1.15 : 0.75}" stroke-linecap="round"/>`;
    }

    // 48 fine CNC diamond knurl flutes around the encoder collar
    let knurls = '';
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const x1 = Math.cos(a) * 32.2;
      const y1 = Math.sin(a) * 32.2;
      const x2 = Math.cos(a) * 35.6;
      const y2 = Math.sin(a) * 35.6;
      knurls += `<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}"
        stroke="${i % 2 === 0 ? 'rgba(28,26,22,0.34)' : 'rgba(255,255,255,0.68)'}" stroke-width="0.95" stroke-linecap="round"/>`;
    }

    // 12 crisp pinpoint segments inside OLED
    let segs = '';
    for (let i = 0; i < 12; i++) {
      segs += `<rect class="oled-seg" data-i="${i}" x="${210 + i * 10.2}" y="129.5" width="7" height="3" rx="1" fill="#232830"/>`;
    }

    return `
      ${unibodyMarkup(u, 56, 80, 308, 104, 16)}

      <!-- Hairline graduation marks -->
      <g>${ticks}</g>

      <!-- Tight machined circular collar moat -->
      <circle cx="${DIAL_CX}" cy="${DIAL_CY + 0.9}" r="38.2" fill="none" stroke="rgba(255,255,255,0.82)" stroke-width="1"/>
      <circle cx="${DIAL_CX}" cy="${DIAL_CY}" r="38.2" fill="#202226"/>

      <!-- Interactive Knurled CNC Rotary Dial -->
      <g class="dial-hit grabbable">
        <!-- Soft directional cast shadow onto aluminum deck -->
        <circle cx="${DIAL_CX + 2}" cy="${DIAL_CY + 5}" r="35.5" fill="rgba(22,20,16,0.28)" filter="url(#${u}-part-shadow)"/>
        <!-- Light-locked knurled rim cylinder -->
        <circle cx="${DIAL_CX}" cy="${DIAL_CY + 1.4}" r="35.8" fill="url(#${u}-rim-light)"/>
        <!-- Rotating knurled perimeter ring -->
        <g class="dial-knurl-rotor" transform="translate(${DIAL_CX} ${DIAL_CY})">
          <circle r="35.6" fill="url(#${u}-rim-light)" stroke="rgba(28,26,22,0.22)" stroke-width="0.65"/>
          ${knurls}
        </g>
        <!-- Light-locked anisotropic brushed aluminum crown (stays physically consistent with overhead lamp!) -->
        <circle cx="${DIAL_CX}" cy="${DIAL_CY}" r="31.8" fill="url(#${u}-crown-base)" stroke="rgba(255,255,255,0.9)" stroke-width="0.95"/>
        <!-- Subtle anisotropic conical reflection wedges -->
        <path d="M ${DIAL_CX} ${DIAL_CY} L ${DIAL_CX - 22} ${DIAL_CY - 22} A 31.4 31.4 0 0 1 ${DIAL_CX + 8} ${DIAL_CY - 30} Z"
          fill="#FFFFFF" opacity="0.22" pointer-events="none"/>
        <path d="M ${DIAL_CX} ${DIAL_CY} L ${DIAL_CX + 22} ${DIAL_CY + 22} A 31.4 31.4 0 0 1 ${DIAL_CX - 8} ${DIAL_CY + 30} Z"
          fill="#FFFFFF" opacity="0.14" pointer-events="none"/>
        <!-- Subtle fine concentric lathe ring -->
        <circle cx="${DIAL_CX}" cy="${DIAL_CY}" r="22.5" fill="none" stroke="rgba(28,26,22,0.065)" stroke-width="0.75"/>

        <!-- Rotating sculpted concave International Orange finger dimple -->
        <g class="dial-dimple-g" transform="translate(${DIAL_CX} ${DIAL_CY})">
          <g class="dimple-pos" transform="translate(0 -20.5)">
            <circle cy="0.6" r="4.5" fill="rgba(255,255,255,0.75)"/>
            <circle r="4.3" fill="url(#${u}-dimple-fill)" stroke="rgba(120,28,0,0.45)" stroke-width="0.6"/>
          </g>
        </g>
      </g>

      <!-- Right half: Flush Sapphire OLED + Clean Micro-Keys -->
      ${oledFrameMarkup(u, 198, 96, 144, 44, 8)}
      <g>
        <text class="mono oled-val" x="210" y="120" font-size="20" font-weight="650" letter-spacing="-0.02em" fill="#F4F6F9">${this._fmt(this.value)}</text>
        <text class="oled-tag" x="331" y="117.5" text-anchor="end" font-size="9.5" font-weight="600" letter-spacing="0.06em" fill="#FF631F">${this.a('tag', 'FIT')}</text>
        ${segs}
        <rect x="198" y="96" width="144" height="44" rx="8" fill="url(#${u}-oled-sheen)" pointer-events="none"/>
      </g>

      <!-- Tight machined sockets for tactile - and + micro-keys -->
      ${socketMarkup(u, 198, 148, 68, 25, 7)}
      ${socketMarkup(u, 274, 148, 68, 25, 7)}

      <g class="btn-minus hit">
        <rect x="199.5" y="151" width="65" height="20.5" rx="5.8" fill="#B5B1A7"/>
        <g class="cap-minus">
          <rect x="199.5" y="149.2" width="65" height="20.5" rx="5.8" fill="url(#${u}-cap-ivory)" stroke="rgba(255,255,255,0.9)" stroke-width="0.8"/>
          <line x1="227" y1="159.5" x2="237" y2="159.5" stroke="#2D2C28" stroke-width="1.75" stroke-linecap="round"/>
        </g>
      </g>

      <g class="btn-plus hit">
        <rect x="275.5" y="151" width="65" height="20.5" rx="5.8" fill="#131518"/>
        <g class="cap-plus">
          <rect x="275.5" y="149.2" width="65" height="20.5" rx="5.8" fill="url(#${u}-cap-dark)" stroke="rgba(255,255,255,0.14)" stroke-width="0.8"/>
          <line x1="303" y1="159.5" x2="313" y2="159.5" stroke="#F4F3EE" stroke-width="1.75" stroke-linecap="round"/>
          <line x1="308" y1="154.5" x2="308" y2="164.5" stroke="#F4F3EE" stroke-width="1.75" stroke-linecap="round"/>
        </g>
      </g>
    `;
  }

  setup() {
    this.dialHit = this.q('.dial-hit');
    this.knurlRotor = this.q('.dial-knurl-rotor');
    this.dimplePos = this.q('.dimple-pos');
    this.oledVal = this.q('.oled-val');
    this.oledTag = this.q('.oled-tag');
    this.segs = this.qa('.oled-seg');
    this.ticks = this.qa('.d-tick');
    this.btnMinus = this.q('.btn-minus');
    this.btnPlus = this.q('.btn-plus'); this.btnMinus.dataset.tap = ''; this.btnPlus.dataset.tap = '';
    this.dialHit.style.touchAction = 'none';   // turning the dial must not scroll the page
    this.dialHit.addEventListener('touchstart', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    this.capMinus = this.q('.cap-minus');
    this.capPlus = this.q('.cap-plus');

    const angleToVal = (pt) => {
      let deg = Math.atan2(pt.y - DIAL_CY, pt.x - DIAL_CX) * (180 / Math.PI);
      if (deg > 90) deg -= 360;
      const frac = clamp((deg - -225) / 270);
      const raw = this.minV + frac * (this.maxV - this.minV);
      return Math.round(raw / this.stepV) * this.stepV;
    };

    this.dialHit.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this._seq = 0;
      this._pid = e.pointerId;
      this.dialHit.setPointerCapture(e.pointerId);
      this.dialHit.classList.add('grabbing');
      this.setHint(null, false);
      this._setValue(angleToVal(this.svgPoint(e)));
    });
    this.dialHit.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this._pid) return;
      this._setValue(angleToVal(this.svgPoint(e)));
    });
    const endDrag = (e) => {
      if (e.pointerId !== this._pid) return;
      this._pid = null;
      this.dialHit.classList.remove('grabbing');
    };
    this.dialHit.addEventListener('pointerup', endDrag);
    this.dialHit.addEventListener('pointercancel', endDrag);

    this.btnMinus.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this._seq = 0;
      this.setHint(null, false);
      this.minusSpr.target = 1;
      foley.domeDown();
      this._setValue(this.value - this.stepV);
      this.kick();
    });
    this.btnMinus.addEventListener('pointerup', () => {
      this.minusSpr.target = 0;
      foley.domeUp();
      this.kick();
    });

    this.btnPlus.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this._seq = 0;
      this.setHint(null, false);
      this.plusSpr.target = 1;
      foley.domeDown();
      this._setValue(this.value + this.stepV);
      this.kick();
    });
    this.btnPlus.addEventListener('pointerup', () => {
      this.plusSpr.target = 0;
      foley.domeUp();
      this.kick();
    });
  }

  onKeyDown(e) {
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      this._setValue(this.value + this.stepV);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      this._setValue(this.value - this.stepV);
    } else {
      super.onKeyDown(e);
    }
  }

  _setValue(v) {
    const next = clamp(Math.round(v / this.stepV) * this.stepV, this.minV, this.maxV);
    if (next !== this.value) {
      this.value = next;
      this.valSpr.target = next;
      foley.detentTick(Math.round(next / this.stepV));
      this.emit('change', { value: next });
      this.kick();
    }
  }

  play() {
    this.setHint(null, false);
    this._autoStart = this.value > 140 ? 100 : this.value;
    this._autoEnd = this.value > 140 ? 60 : 175;
    this.value = this._autoStart;
    this.valSpr.snap(this._autoStart);
    this._lastStep = this._autoStart;
    this._seq = 0.001;
    this.kick();
  }

  reset() {
    this._seq = 0;
    this.value = 100;
    this.valSpr.target = 100;
    this.minusSpr.target = 0;
    this.plusSpr.target = 0;
    this.kick();
  }

  stepFrame(dt) {
    if (this._seq > 0) {
      this._seq += dt;
      const p = clamp(this._seq / 0.92);
      const eased = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      const cur = Math.round(lerp(this._autoStart, this._autoEnd, eased) / this.stepV) * this.stepV;
      if (cur !== this._lastStep) {
        this._lastStep = cur;
        this.value = cur;
        this.valSpr.target = cur;
        foley.detentTick(Math.round(cur / this.stepV));
        this.emit('change', { value: cur });
      }
      if (p >= 1) this._seq = 0;
    }

    const v = this.valSpr.step(dt);
    const mp = clamp(this.minusSpr.step(dt), -0.08, 1.1);
    const pp = clamp(this.plusSpr.step(dt), -0.08, 1.1);

    const frac = clamp((v - this.minV) / (this.maxV - this.minV));
    const deg = -135 + frac * 270;
    const rad = (deg - 90) * (Math.PI / 180);
    // Rotate fine knurl teeth while keeping crown studio highlight & dimple inner shading light-locked!
    this.knurlRotor.setAttribute('transform', `translate(${DIAL_CX} ${DIAL_CY}) rotate(${deg.toFixed(2)})`);
    this.dimplePos.setAttribute('transform', `translate(${(Math.cos(rad) * 20.5).toFixed(2)} ${(Math.sin(rad) * 20.5).toFixed(2)})`);

    const rounded = Math.round(v);
    this.oledVal.textContent = this._fmt(this.stepV < 1 ? Math.round(v / this.stepV) * this.stepV : rounded);
    if (!this.hasAttribute('tag')) this.oledTag.textContent = rounded === 100 ? 'FIT' : (rounded > 100 ? 'ZOOM' : 'OUT');

    const litSegs = Math.round(frac * 12);
    for (let i = 0; i < this.segs.length; i++) {
      this.segs[i].setAttribute('fill', i < litSegs ? (i >= 9 ? '#FF5005' : '#E8ECEF') : '#22272F');
    }
    const litTicks = Math.round(frac * 24);
    for (let i = 0; i < this.ticks.length; i++) {
      const major = i % 6 === 0;
      this.ticks[i].setAttribute('stroke', i <= litTicks ? '#FF5005' : (major ? '#55534D' : '#AAA69D'));
    }

    this.capMinus.setAttribute('transform', `translate(0 ${(mp * 1.9).toFixed(2)})`);
    this.capPlus.setAttribute('transform', `translate(0 ${(pp * 1.9).toFixed(2)})`);

    return (
      this._seq > 0 ||
      !this.valSpr.isSettled(0.05) ||
      !this.minusSpr.isSettled() ||
      !this.plusSpr.isSettled()
    );
  }
}

customElements.define('hw-stepper', HwStepper);

}


{ // ---- slider ----
// 6. Precision Range Slider (<hw-slider>) — TE TX-6 Studio Fader + Pinpoint LED Ladder + Flush OLED
// Clean seamless unibody, 14 laser-drilled micro-LED level pips, ultra-crisp hairline scale ticks,
// and a sculpted dual-slope anodized aluminum fader cap with inlaid International Orange index line.

const TRACK_X0 = 74;
const TRACK_X1 = 346;
const TRACK_Y = 148;

class HwSlider extends HardwareStageBase {
  constructor() {
    super('Drag fader or use ← / →');
    this.value = 32;
    this.valSpr = new Spring(32, 330, 27);
    this.grabSpr = new Spring(0, 440, 29);
    this._pid = null;
    this._lastDetent = 30;
    this._seq = 0;
    this._autoFrom = 22;
    this._autoTo = 84;
  }

  box() { return [36, 72, 348, 122]; }

  _map(p) { const st = this.stepV; return Math.round((this.minV + (p / 100) * (this.maxV - this.minV)) / st) * st; }

  _fmt(v) {
    const u = this.a('unit', '%');
    if (u === 'inr') return v >= 100000 ? `₹${(v / 100000).toFixed(v % 100000 ? 1 : 0)}L` : `₹${Math.round(v / 1000)}k`;
    return u === '%' ? `${v}%` : `${v} ${u}`;
  }

  /** set the fader to a value in the attribute range, without a sound or event */
  setValue(v) { const p = clamp(((v - this.minV) / (this.maxV - this.minV || 1)) * 100, 0, 100); this.value = p; this.valSpr.snap(p); this._lastDetent = Math.round(p / 5) * 5; this._lastMapped = this._map(p); this.kick(); }

  defs(u) {
    return `
      <!-- Sculpted dual-slope concave machined aluminum fader cap -->
      <linearGradient id="${u}-fader-slope" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#D4D1C8"/>
        <stop offset="22%" stop-color="#FAF9F5"/>
        <stop offset="47%" stop-color="#C9C5BC"/>
        <stop offset="53%" stop-color="#C9C5BC"/>
        <stop offset="78%" stop-color="#F7F6F1"/>
        <stop offset="100%" stop-color="#C4C0B7"/>
      </linearGradient>
    `;
  }

  markup(u) {
    this.minV = Number(this.a('min', 0)); this.maxV = Number(this.a('max', 100)); this.stepV = Number(this.a('step', 1)) || 1;
    if (this.hasAttribute('value')) { const v = Number(this.getAttribute('value')); const p = clamp(((v - this.minV) / (this.maxV - this.minV || 1)) * 100, 0, 100); this.value = p; this.valSpr.snap(p); this._lastDetent = Math.round(p / 5) * 5; this._lastMapped = this._map(p); }
    // 14 laser-drilled pinpoint LED pips across upper left (replacing clunky grey bricks)
    let leds = '';
    for (let i = 0; i < 14; i++) {
      const lx = 68 + i * 14.2;
      leds += `
        <circle cx="${lx.toFixed(1)}" cy="103.5" r="2.35" fill="rgba(255,255,255,0.75)"/>
        <circle cx="${lx.toFixed(1)}" cy="103" r="2.3" fill="rgba(24,22,18,0.45)"/>
        <circle class="f-led" data-i="${i}" cx="${lx.toFixed(1)}" cy="103" r="1.9" fill="#3B3D42"/>
      `;
    }

    // Ultra-crisp hairline calibration ticks (minimal labels: 0, 50, 100)
    let ticks = '';
    for (let i = 0; i <= 20; i++) {
      const tx = lerp(TRACK_X0, TRACK_X1, i / 20);
      const major = i % 10 === 0;
      const mid = i % 5 === 0 && !major;
      const len = major ? 6.5 : (mid ? 4.5 : 3);
      const col = major ? '#5A5750' : '#A9A59C';
      const sw = major ? 0.95 : 0.65;
      ticks += `<line x1="${tx.toFixed(1)}" y1="${(TRACK_Y - 10 - len).toFixed(1)}" x2="${tx.toFixed(1)}" y2="${(TRACK_Y - 10).toFixed(1)}" stroke="${col}" stroke-width="${sw}" stroke-linecap="round"/>`;
      ticks += `<line x1="${tx.toFixed(1)}" y1="${(TRACK_Y + 10).toFixed(1)}" x2="${tx.toFixed(1)}" y2="${(TRACK_Y + 10 + len).toFixed(1)}" stroke="${col}" stroke-width="${sw}" stroke-linecap="round"/>`;
      if (major) {
        ticks += `<text class="mono" x="${tx.toFixed(1)}" y="${(TRACK_Y + 25.5).toFixed(1)}" text-anchor="middle" font-size="7.2" font-weight="600" fill="#827E75">${this.hasAttribute('unit') ? this._fmt(this._map(i * 5)).replace(' ', '') : i * 5}</text>`;
      }
    }

    return `
      ${unibodyMarkup(u, 44, 80, 332, 104, 16)}

      <!-- Pinpoint laser-drilled LED level strip -->
      <g>${leds}</g>

      <!-- Flush sapphire OLED numeric capsule -->
      ${oledFrameMarkup(u, 290, 91, 68, 25, 6.5)}
      <text class="mono f-val" x="324" y="108" text-anchor="middle" font-size="12.5" font-weight="650" fill="#F4F6F9">${this.hasAttribute('unit') ? this._fmt(this._map(this.value)) : '32%'}</text>
      <rect x="290" y="91" width="68" height="25" rx="6.5" fill="url(#${u}-oled-sheen)" pointer-events="none"/>

      <!-- Delicate millimeter hairline ticks -->
      <g>${ticks}</g>

      <!-- Precision CNC milled dust-felt slot + Sculpted Fader Cap -->
      <g class="track-hit grabbable">
        <rect x="58" y="122" width="304" height="52" fill="transparent"/>
        <!-- Lower aluminum chamfer catchlight -->
        <rect x="${TRACK_X0 - 6}" y="${TRACK_Y - 3.6}" width="${TRACK_X1 - TRACK_X0 + 12}" height="8.2" rx="4.1"
          fill="none" stroke="rgba(255,255,255,0.82)" stroke-width="0.95" transform="translate(0 0.8)"/>
        <!-- Deep dark dust-felt channel -->
        <rect x="${TRACK_X0 - 6}" y="${TRACK_Y - 3.8}" width="${TRACK_X1 - TRACK_X0 + 12}" height="7.6" rx="3.8"
          fill="#1A1C20" stroke="rgba(18,17,15,0.45)" stroke-width="0.8"/>
        <!-- Active hairline runner -->
        <line class="track-fill" x1="${TRACK_X0}" y1="${TRACK_Y}" x2="160" y2="${TRACK_Y}" stroke="#FF5005" stroke-width="1.8" stroke-linecap="round"/>

        <!-- Sculpted Concave Anodized Aluminum Fader Cap -->
        <g class="fader-thumb" transform="translate(160 ${TRACK_Y})">
          <!-- Directional contact shadow cast onto aluminum deck -->
          <rect class="thumb-shadow" x="-14.5" y="-14.5" width="31" height="39" rx="6"
            fill="rgba(20,18,15,0.32)" filter="url(#${u}-part-shadow)"/>
          <!-- Machined lower chamfer wall -->
          <rect x="-15" y="-17.5" width="30" height="37.5" rx="5.5" fill="#B5B1A7"/>
          <!-- Concave dual-slope top surface -->
          <rect x="-15" y="-19.5" width="30" height="36.5" rx="5.5" fill="url(#${u}-fader-slope)"
            stroke="rgba(255,255,255,0.9)" stroke-width="0.85"/>
          <rect x="-14.75" y="-19.25" width="29.5" height="36" rx="5.25" fill="none"
            stroke="rgba(28,26,22,0.16)" stroke-width="0.6"/>
          <!-- Subtle milled grip lines -->
          <line x1="-8.5" y1="-14" x2="-8.5" y2="11.5" stroke="rgba(28,26,22,0.14)" stroke-width="0.8"/>
          <line x1="8.5" y1="-14" x2="8.5" y2="11.5" stroke="rgba(28,26,22,0.14)" stroke-width="0.8"/>
          <!-- Razor-sharp inlaid International Orange hairline -->
          <rect x="-1.25" y="-18.5" width="2.5" height="34.5" rx="1.1" fill="#FF5005"/>
        </g>
      </g>
    `;
  }

  setup() {
    this.trackHit = this.q('.track-hit');
    this.thumb = this.q('.fader-thumb');
    this.thumbShadow = this.q('.thumb-shadow');
    this.trackFill = this.q('.track-fill');
    this.valEl = this.q('.f-val');
    this.leds = this.qa('.f-led');

    const xToVal = (pt) => clamp(((pt.x - TRACK_X0) / (TRACK_X1 - TRACK_X0)) * 100, 0, 100);

    this.trackHit.style.touchAction = 'none';   // dragging the fader must not scroll the page
    this.trackHit.addEventListener('touchstart', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    this.trackHit.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this._seq = 0;
      this._pid = e.pointerId;
      this.trackHit.setPointerCapture(e.pointerId);
      this.trackHit.classList.add('grabbing');
      this.grabSpr.target = 1;
      this.setHint(null, false);
      this._setVal(xToVal(this.svgPoint(e)));
    });
    this.trackHit.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this._pid) return;
      this._setVal(xToVal(this.svgPoint(e)));
    });
    const end = (e) => {
      if (e.pointerId !== this._pid) return;
      this._pid = null;
      this.trackHit.classList.remove('grabbing');
      this.grabSpr.target = 0;
      this.kick();
    };
    this.trackHit.addEventListener('pointerup', end);
    this.trackHit.addEventListener('pointercancel', end);
  }

  onKeyDown(e) {
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      this._setVal(Math.min(100, Math.round(this.value / 5) * 5 + 5));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      this._setVal(Math.max(0, Math.round(this.value / 5) * 5 - 5));
    } else {
      super.onKeyDown(e);
    }
  }

  _setVal(v) {
    this.value = clamp(v, 0, 100);
    this.valSpr.target = this.value;
    const det = Math.round(this.value / 5) * 5;
    if (det !== this._lastDetent) {
      this._lastDetent = det;
      foley.detentTick(det / 5);
      if (!this.hasAttribute('unit')) this.emit('change', { value: Math.round(this.value) });
    }
    if (this.hasAttribute('unit')) { const m = this._map(this.value); if (m !== this._lastMapped) { this._lastMapped = m; this.emit('change', { value: m }); } }
    this.kick();
  }

  play() {
    this.setHint(null, false);
    this._autoFrom = this.value > 65 ? 84 : 22;
    this._autoTo = this.value > 65 ? 24 : 86;
    this.value = this._autoFrom;
    this.valSpr.snap(this._autoFrom);
    this._lastDetent = Math.round(this._autoFrom / 5) * 5;
    this._seq = 0.001;
    this.kick();
  }

  reset() {
    this._seq = 0;
    this.value = 32;
    this.valSpr.target = 32;
    this.grabSpr.target = 0;
    this.kick();
  }

  stepFrame(dt) {
    if (this._seq > 0) {
      this._seq += dt;
      const p = clamp(this._seq / 0.9);
      const eased = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      this._setVal(lerp(this._autoFrom, this._autoTo, eased));
      if (p >= 1) this._seq = 0;
    }

    const v = clamp(this.valSpr.step(dt), -2, 102);
    const g = clamp(this.grabSpr.step(dt), 0, 1);

    const x = lerp(TRACK_X0, TRACK_X1, clamp(v / 100));
    this.thumb.setAttribute('transform', `translate(${x.toFixed(2)} ${(TRACK_Y + g * 1.2).toFixed(2)})`);
    this.thumbShadow.setAttribute('opacity', lerp(0.95, 0.45, g).toFixed(3));
    this.trackFill.setAttribute('x2', x.toFixed(2));

    const rounded = Math.round(clamp(v, 0, 100));
    this.valEl.textContent = this.hasAttribute('unit') ? this._fmt(this._map(clamp(v, 0, 100))) : `${rounded}%`;

    const litCount = Math.round((rounded / 100) * 14);
    for (let i = 0; i < this.leds.length; i++) {
      let col = '#3B3D42';
      if (i < litCount) {
        col = i >= 11 ? '#FF5005' : (i >= 8 ? '#E5A014' : '#1FC465');
      }
      this.leds[i].setAttribute('fill', col);
    }

    return this._seq > 0 || !this.valSpr.isSettled(0.05) || !this.grabSpr.isSettled();
  }
}

customElements.define('hw-slider', HwSlider);

}


{ // ---- copy ----
// 1. Copy Key (<hw-copy>) — Dieter Rams Seamless Unibody + Mechanical Split-Drum + Concave ET66 Keycap
// Zero surface clutter: tight CNC socket, sculpted matte-charcoal dome keycap with physical plunge,
// and flush sapphire-framed rolling status drum snapping cleanly from Copy link to Copied.

class HwCopy extends HardwareStageBase {
  box() { return [60, 80, 300, 106]; }

  constructor() {
    super('Click Copy or press Space');
    this.copied = false;
    this.pressSpr = new Spring(0, 560, 32);
    this.drumSpr = new Spring(0, 260, 24);
    this.ledSpr = new Spring(0, 240, 24);
    this._seq = 0;
    this._stage = 0;
  }

  defs(u) {
    return `
      <clipPath id="${u}-drum-clip">
        <rect x="85" y="106" width="136" height="52" rx="8"/>
      </clipPath>
      <linearGradient id="${u}-drum-shade" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#000000" stop-opacity="0.52"/>
        <stop offset="18%" stop-color="#000000" stop-opacity="0.06"/>
        <stop offset="50%" stop-color="#FFFFFF" stop-opacity="0.03"/>
        <stop offset="82%" stop-color="#000000" stop-opacity="0.06"/>
        <stop offset="100%" stop-color="#000000" stop-opacity="0.54"/>
      </linearGradient>
    `;
  }

  markup(u) {
    return `
      ${unibodyMarkup(u, 68, 88, 284, 88, 16)}

      <!-- Flush sapphire-framed mechanical split-drum status window -->
      ${oledFrameMarkup(u, 84, 105, 138, 54, 9)}
      <g clip-path="url(#${u}-drum-clip)">
        <g class="drum-strip">
          <!-- Face 0: Copy link -->
          <rect x="85" y="106" width="136" height="52" fill="#13161B"/>
          <g transform="translate(102 126)" stroke="#8E96A3" stroke-width="1.45" fill="none" stroke-linecap="round" stroke-linejoin="round">
            <rect x="0" y="3.2" width="7.8" height="8.8" rx="1.5"/>
            <path d="M3.2 3.2V1.5A1.5 1.5 0 0 1 4.7 0H9.7A1.5 1.5 0 0 1 11.2 1.5V7.8A1.5 1.5 0 0 1 9.7 9.3H7.8"/>
          </g>
          <text x="122" y="136.5" font-size="12.5" font-weight="550" letter-spacing="-0.01em" fill="#D9DEE6">${this.a('label', 'Copy link')}</text>

          <!-- Physical machined seam -->
          <line x1="85" y1="158" x2="221" y2="158" stroke="#08090B" stroke-width="1.2"/>

          <!-- Face 1: Copied (Braun Signal Green) -->
          <rect x="85" y="158" width="136" height="52" fill="#158E4A"/>
          <path d="M102 184.5 L106.5 189 L115 179.5" fill="none" stroke="#FFFFFF" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
          <text x="124" y="188.5" font-size="12.5" font-weight="600" letter-spacing="-0.01em" fill="#FFFFFF">${this.a('done', 'Copied')}</text>
        </g>
        <!-- Cylindrical optical drum curvature shadow -->
        <rect x="85" y="106" width="136" height="52" fill="url(#${u}-drum-shade)" pointer-events="none"/>
        <rect x="85" y="106" width="136" height="52" rx="8" fill="url(#${u}-oled-sheen)" pointer-events="none"/>
      </g>

      <!-- Pinpoint laser-drilled LED between drum and key -->
      ${pinholeLedMarkup(u, 229, 98, 'copy-led', 2.25)}

      <!-- Tight CNC keycap socket -->
      ${socketMarkup(u, 236, 105, 100, 54, 10)}

      <!-- Interactive Sculpted ET66 Matte Charcoal Keycap -->
      <g class="copy-hit hit">
        <g class="key-assembly" transform-origin="286 132">
          <!-- Bottom edge ambient lip inside socket (collapses cleanly on plunge) -->
          <rect class="key-depth" x="238" y="109.5" width="96" height="47.5" rx="8.5" fill="#121417"/>
          <!-- Sculpted keycap face -->
          <g class="key-top">
            <rect x="238" y="106.5" width="96" height="47.5" rx="8.5" fill="url(#${u}-cap-dark)"/>
            <!-- Concave tactile finger dish illumination -->
            <rect x="238" y="106.5" width="96" height="47.5" rx="8.5" fill="url(#${u}-cap-dark-dish)"/>
            <!-- Razor top chamfer highlight -->
            <rect class="hover-rim" x="238.5" y="107" width="95" height="46.5" rx="8"
              fill="none" stroke="#FFFFFF" stroke-opacity="0.14" stroke-width="0.85"/>
            <!-- Minimal tactile orange/green pip + crisp grotesque label -->
            <circle class="key-pip" cx="286" cy="117" r="2" fill="#FF5005"/>
            <text x="286" y="138" text-anchor="middle" font-size="12" font-weight="600" letter-spacing="0.10em" fill="#F2F1EC">COPY</text>
          </g>
          <!-- Subtle upper socket cast shadow appearing as key sinks into aluminum deck -->
          <rect class="key-inshadow" x="238" y="106.5" width="96" height="8" rx="4" fill="#0A0B0D" opacity="0" pointer-events="none"/>
        </g>
      </g>
    `;
  }

  setup() {
    this.hit = this.q('.copy-hit');
    this.keyTop = this.q('.key-top');
    this.keyInShadow = this.q('.key-inshadow');
    this.keyPip = this.q('.key-pip');
    this.drumStrip = this.q('.drum-strip');
    this.ledEl = this.q('.copy-led');
    this.ledHalo = this.q('.copy-led-halo');

    this.hit.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.setHint(null, false);
      this.pressSpr.target = 1;
      foley.domeDown();
      this.kick();
    });

    const release = () => {
      if (this.pressSpr.target > 0.5) {
        this.pressSpr.target = 0;
        foley.domeUp();
        this._triggerCopy();
        this.kick();
      }
    };
    this.hit.addEventListener('pointerup', release);
    this.hit.addEventListener('pointerleave', () => {
      if (this.pressSpr.target > 0.5) {
        this.pressSpr.target = 0;
        this.kick();
      }
    });
  }

  _triggerCopy() {
    this.copied = !this.copied;
    this.drumSpr.target = this.copied ? 1 : 0;
    this.ledSpr.target = this.copied ? 1 : 0;
    if (this.copied) {
      foley.latchSlide();
      foley.piezoConfirm();
      const val = typeof this.valueFn === 'function' ? String(this.valueFn() || '') : (this.getAttribute('value') || '');
      clearTimeout(this._back);
      this._back = setTimeout(() => { if (this.copied) { this.copied = false; this.drumSpr.target = 0; this.ledSpr.target = 0; this.kick(); } }, 2600);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(val).catch(() => {});
      }
      this.emit('copy', { value: val, copied: true });
    } else {
      foley.latchSlide();
      this.emit('copy', { copied: false });
    }
  }

  play() {
    this.setHint(null, false);
    this.copied = false;
    this.drumSpr.snap(0);
    this.ledSpr.snap(0);
    this.pressSpr.snap(0);
    this._seq = 0.001;
    this._stage = 0;
    this.kick();
  }

  reset() {
    this._seq = 0;
    this._stage = 0;
    this.copied = false;
    this.pressSpr.target = 0;
    this.drumSpr.target = 0;
    this.ledSpr.target = 0;
    this.kick();
  }

  stepFrame(dt) {
    if (this._seq > 0) {
      this._seq += dt;
      if (this._stage === 0 && this._seq >= 0.04) {
        this._stage = 1;
        this.pressSpr.target = 1;
        foley.domeDown();
      } else if (this._stage === 1 && this._seq >= 0.22) {
        this._stage = 2;
        this.pressSpr.target = 0;
        foley.domeUp();
        this.copied = true;
        this.drumSpr.target = 1;
        this.ledSpr.target = 1;
        foley.latchSlide();
        foley.piezoConfirm();
        this.emit('copy', { value: this.getAttribute('value') || 'https://zerowing.in/field/', copied: true });
      } else if (this._stage === 2 && this._seq >= 1.0) {
        this._seq = 0;
      }
    }

    const p = clamp(this.pressSpr.step(dt), -0.08, 1.12);
    const d = this.drumSpr.step(dt);
    const l = clamp(this.ledSpr.step(dt), 0, 1);

    // Physical key plunge straight into machined socket + subtle optical scale + inner shadow
    const dy = p * 3.0;
    const sc = lerp(1, 0.985, clamp(p));
    this.keyTop.setAttribute('transform', `translate(286 ${(130 + dy).toFixed(2)}) scale(${sc.toFixed(4)}) translate(-286 -130)`);
    this.keyInShadow.setAttribute('opacity', (clamp(p) * 0.36).toFixed(3));
    this.keyPip.setAttribute('fill', l > 0.5 ? '#20C967' : '#FF5005');

    // Rolling mechanical drum
    this.drumStrip.setAttribute('transform', `translate(0 ${(-d * 52).toFixed(2)})`);

    // Laser-drilled pinpoint LED
    this.ledEl.setAttribute('fill', l > 0.15 ? '#20C967' : '#33353A');
    this.ledHalo.setAttribute('opacity', (l * 0.55).toFixed(3));

    return (
      this._seq > 0 ||
      !this.pressSpr.isSettled() ||
      !this.drumSpr.isSettled() ||
      !this.ledSpr.isSettled()
    );
  }
}

customElements.define('hw-copy', HwCopy);

}


{ // ---- search ----
// 9. Rail-Slide Search (<hw-search>) — Precision Telescoping CNC Guide Rods + Seamless OLED Cradle
// Compact ⌘K unibody pod expands smoothly on twin brushed-stainless linear rods seated in milled
// aluminum bushings, seamlessly docking a titanium-framed OLED search bay between ⌘K and orange ↵.

const QUERY = 'braun button';

class HwSearch extends HardwareStageBase {
  constructor() {
    super('Click ⌘K to expand search');
    this.open = false;
    this.ran = false;
    this.expSpr = new Spring(0, 225, 24);
    this.cmdSpr = new Spring(0, 560, 32);
    this.retSpr = new Spring(0, 560, 32);
    this.typeProgress = 0;
    this._lastCharCount = 0;
    this._seq = 0;
    this._stage = 0;
  }

  defs(u) {
    return `
      <clipPath id="${u}-oled-clip">
        <rect class="oled-clip-rect" x="210" y="108" width="0" height="48" rx="7"/>
      </clipPath>
      <linearGradient id="${u}-cradle-ti" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#D9D6CE"/>
        <stop offset="50%" stop-color="#CCC9C0"/>
        <stop offset="100%" stop-color="#B9B5AC"/>
      </linearGradient>
    `;
  }

  markup(u) {
    return `
      <!-- Twin exposed brushed stainless-steel telescoping guide rods (anchored inside pod bushings) -->
      <g class="rails-g" opacity="0">
        <!-- Soft studio shadow cast below the twin rods -->
        <rect class="rail-sh" x="180" y="114" width="60" height="48" rx="8" fill="rgba(24,22,18,0.12)" filter="url(#${u}-ao-wide)"/>
        <!-- Upper stainless guide rod -->
        <rect class="rail-top" x="180" y="106" width="60" height="5.2" rx="2.6" fill="url(#${u}-steel-v)" stroke="rgba(26,24,20,0.28)" stroke-width="0.6"/>
        <!-- Lower stainless guide rod -->
        <rect class="rail-bot" x="180" y="152.8" width="60" height="5.2" rx="2.6" fill="url(#${u}-steel-v)" stroke="rgba(26,24,20,0.28)" stroke-width="0.6"/>
      </g>

      <!-- Precision-milled Titanium OLED Search Cradle riding cleanly on the twin steel guide rods -->
      <g class="oled-group" opacity="0">
        <!-- Cradle soft contact shadow -->
        <rect class="cradle-sh" x="210" y="107" width="0" height="56" rx="10" fill="rgba(22,20,16,0.18)" filter="url(#${u}-part-shadow)"/>
        <!-- Outer precision-milled titanium bridge collar -->
        <rect class="cradle-body" x="210" y="103" width="0" height="58" rx="10" fill="url(#${u}-cradle-ti)" stroke="rgba(255,255,255,0.72)" stroke-width="0.85"/>
        <rect class="cradle-rim" x="210" y="103" width="0" height="58" rx="10" fill="none" stroke="rgba(28,26,22,0.18)" stroke-width="0.65"/>
        <!-- Flush recessed sapphire OLED window inside cradle -->
        <rect class="oled-bg" x="210" y="108" width="0" height="48" rx="7" fill="url(#${u}-oled-glass)" stroke="rgba(0,0,0,0.55)" stroke-width="1"/>

        <g clip-path="url(#${u}-oled-clip)">
          <!-- Minimal geometric loupe with clean optical left margin -->
          <g transform="translate(139 125.5)" stroke="#757E8B" stroke-width="1.5" fill="none" stroke-linecap="round">
            <circle cx="5.2" cy="5.2" r="4.5"/>
            <line x1="8.7" y1="8.7" x2="11.8" y2="11.8"/>
          </g>
          <text class="mono search-txt" x="157" y="135.5" font-size="12.5" font-weight="550" fill="#F4F6FA"></text>
          <rect class="search-cursor" x="157" y="122.5" width="6.2" height="15" rx="1" fill="#FF5005"/>
          <text class="mono search-meta" x="157" y="149" font-size="8" font-weight="550" letter-spacing="0.05em" fill="#6F7886">${this.a('placeholder', 'search components…')}</text>
        </g>
        <rect class="oled-glare" x="210" y="108" width="0" height="48" rx="7" fill="url(#${u}-oled-sheen)" pointer-events="none"/>
      </g>

      <!-- Left Sliding Unibody Pod: Sculpted ⌘K Keycap + Inner Rod Bushings -->
      <g class="cmd-module" transform="translate(0 0)">
        <!-- Precision cylindrical steel bushings on inner right wall -->
        <rect class="bushing-l" x="252" y="104.2" width="5" height="8.8" rx="1.8" fill="url(#${u}-steel-v)" stroke="rgba(28,26,22,0.28)" stroke-width="0.55" opacity="0"/>
        <rect class="bushing-l2" x="252" y="151" width="5" height="8.8" rx="1.8" fill="url(#${u}-steel-v)" stroke="rgba(28,26,22,0.28)" stroke-width="0.55" opacity="0"/>

        ${unibodyMarkup(u, 165, 92, 90, 80, 15)}
        ${socketMarkup(u, 178, 105, 64, 54, 10)}
        <g class="cmd-hit hit">
          <rect x="180" y="109.5" width="60" height="47.5" rx="8.5" fill="#121417"/>
          <g class="cmd-cap">
            <rect x="180" y="106.5" width="60" height="47.5" rx="8.5" fill="url(#${u}-cap-dark)"/>
            <rect x="180" y="106.5" width="60" height="47.5" rx="8.5" fill="url(#${u}-cap-dark-dish)"/>
            <rect class="hover-rim" x="180.5" y="107" width="59" height="46.5" rx="8"
              fill="none" stroke="#FFFFFF" stroke-opacity="0.14" stroke-width="0.85"/>
            <text class="mono" x="210" y="135" text-anchor="middle" font-size="${this.a('key', '⌘K').length > 3 ? 10.5 : 14}" font-weight="650" letter-spacing="0.03em" fill="#F4F3EE">${this.a('key', '⌘K')}</text>
          </g>
          <rect class="cmd-inshadow" x="180" y="106.5" width="60" height="8" rx="4" fill="#0A0B0D" opacity="0" pointer-events="none"/>
        </g>
      </g>

      <!-- Right Sliding Unibody Pod: Sculpted International Orange Return (↵) Keycap + Inner Bushings -->
      <g class="ret-module" transform="translate(0 0)" opacity="0" pointer-events="none">
        <rect x="165" y="104.2" width="5" height="8.8" rx="1.8" fill="url(#${u}-steel-v)" stroke="rgba(28,26,22,0.28)" stroke-width="0.55"/>
        <rect x="165" y="151" width="5" height="8.8" rx="1.8" fill="url(#${u}-steel-v)" stroke="rgba(28,26,22,0.28)" stroke-width="0.55"/>

        ${unibodyMarkup(u, 168, 92, 84, 80, 15)}
        ${socketMarkup(u, 181, 105, 58, 54, 10)}
        <g class="ret-hit hit">
          <rect x="183" y="109.5" width="54" height="47.5" rx="8.5" fill="#9E2800"/>
          <g class="ret-cap">
            <rect x="183" y="106.5" width="54" height="47.5" rx="8.5" fill="url(#${u}-cap-orange)"/>
            <rect x="183" y="106.5" width="54" height="47.5" rx="8.5" fill="url(#${u}-cap-orange-dish)"/>
            <rect class="hover-rim" x="183.5" y="107" width="53" height="46.5" rx="8"
              fill="none" stroke="#FFFFFF" stroke-opacity="0.28" stroke-width="0.85"/>
            <path d="M216 124.5 V131.5 H204.5 M208.5 127.5 L204 131.5 L208.5 135.5" fill="none" stroke="#FFFFFF" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"/>
          </g>
          <rect class="ret-inshadow" x="183" y="106.5" width="54" height="8" rx="4" fill="#5A1500" opacity="0" pointer-events="none"/>
        </g>
      </g>
    `;
  }

  setup() {
    this.cmdHit = this.q('.cmd-hit');
    this.retHit = this.q('.ret-hit');
    this.cmdMod = this.q('.cmd-module');
    this.retMod = this.q('.ret-module');
    this.cmdCap = this.q('.cmd-cap');
    this.cmdInShadow = this.q('.cmd-inshadow');
    this.retCap = this.q('.ret-cap');
    this.retInShadow = this.q('.ret-inshadow');
    this.bushingL = [this.q('.bushing-l'), this.q('.bushing-l2')];

    this.railsG = this.q('.rails-g');
    this.railTop = this.q('.rail-top');
    this.railBot = this.q('.rail-bot');
    this.railSh = this.q('.rail-sh');

    this.oledG = this.q('.oled-group');
    this.cradleSh = this.q('.cradle-sh');
    this.cradleBody = this.q('.cradle-body');
    this.cradleRim = this.q('.cradle-rim');
    this.oledBg = this.q('.oled-bg');
    this.oledGlare = this.q('.oled-glare');
    this.oledClip = this.q('.oled-clip-rect');

    this.txtEl = this.q('.search-txt');
    this.curEl = this.q('.search-cursor');
    this.metaEl = this.q('.search-meta');
    this._initLive();

    this.cmdHit.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this._seq = 0;
      this.setHint(null, false);
      this.cmdSpr.target = 1;
      foley.domeDown();
      this.kick();
    });
    this.cmdHit.addEventListener('pointerup', () => {
      if (this.cmdSpr.target > 0.5) {
        this.cmdSpr.target = 0;
        foley.domeUp();
        this._toggleOpen();
        this.kick();
      }
    });

    this.retHit.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this._seq = 0;
      this.retSpr.target = 1;
      foley.domeDown();
      this.kick();
    });
    this.retHit.addEventListener('pointerup', () => {
      if (this.retSpr.target > 0.5) {
        this.retSpr.target = 0;
        foley.domeUp();
        this._submitQuery();
        this.kick();
      }
    });
  }

  box() { return this.hasAttribute('open') ? [24, 86, 372, 94] : [40, 84, 340, 96]; }

  /** live: a real text box under the glass, so the phone keyboard types into the OLED */
  _initLive() {
    if (!this.hasAttribute('live')) return;
    const inp = document.createElement('input');
    inp.type = 'text'; inp.setAttribute('enterkeyhint', 'search'); inp.autocomplete = 'off'; inp.spellcheck = false;
    inp.setAttribute('autocapitalize', this.a('caps', 'characters'));
    inp.setAttribute('aria-label', this.a('placeholder', 'Search'));
    // always-open bar: the text box lies over the Search key and the screen, so a finger lands on a real input and
    // the phone keyboard opens; only the ↵ key is left uncovered
    const fixed = this.hasAttribute('open');
    inp.style.cssText = fixed
      ? 'position:absolute;left:0;top:0;width:75%;height:100%;opacity:0;font-size:16px;border:0;padding:0;margin:0;z-index:2;background:transparent;color:transparent;caret-color:transparent;-webkit-appearance:none;appearance:none'
      : 'position:absolute;left:30%;top:30%;width:40%;height:40%;opacity:0;font-size:16px;pointer-events:none;border:0;padding:0';
    if (fixed) {
      inp.addEventListener('pointerdown', () => { this.cmdSpr.target = 1; foley.domeDown(); this.kick(); });
      inp.addEventListener('pointerup', () => { this.cmdSpr.target = 0; foley.domeUp(); this.kick(); });
      inp.addEventListener('pointercancel', () => { this.cmdSpr.target = 0; this.kick(); });
      inp.addEventListener('focus', () => { this.ran = false; this.kick(); });
    }
    this.shadowRoot.appendChild(inp);
    this._inp = inp; this.query = '';
    if (fixed) { this.open = true; this.expSpr.snap(1); this.kick(); }
    // the text is invisible, so the caret must always sit at the end: a tap can otherwise drop it at the start, where Backspace deletes nothing
    const toEnd = () => { try { const n = inp.value.length; if (inp.selectionStart !== n || inp.selectionEnd !== n) inp.setSelectionRange(n, n); } catch (err) {} };
    const sync = () => {
      this.query = inp.value; if (this.query.length > this._lastCharCount) foley.detentTick(this.query.length); this._lastCharCount = this.query.length; this.ran = false; this.emit('input', { query: this.query }); this.kick(); };
    this._sync = sync;
    ['focus', 'pointerup', 'touchend', 'select', 'click'].forEach((t) => inp.addEventListener(t, () => setTimeout(toEnd, 0)));
    inp.addEventListener('beforeinput', (e) => { if (/^delete/.test(e.inputType || '')) this._delSeen = true; });
    inp.addEventListener('input', (e) => {
      e.stopPropagation();   // the box's own input event must not reach the page as if it were ours
      toEnd(); sync(); });
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); this._submitQuery(); }
      else if (e.key === 'Escape') { e.preventDefault(); this.reset(); }
      else if (e.key === 'Backspace') {
        toEnd();
        // fallback: if the browser deleted nothing, take the last character off ourselves
        const before = inp.value; this._delSeen = false;
        setTimeout(() => { if (!this._delSeen && inp.value === before && before.length) { inp.value = before.slice(0, -1); sync(); } }, 0);
      }
      e.stopPropagation(); });
  }

  /** the second OLED line: result count or a hint */
  setMeta(text, good) { this.metaEl.textContent = text; this.metaEl.setAttribute('fill', good ? '#26D172' : '#7A8392'); }

  onKeyDown(e) {
    if (e.key === 'Escape' && this.open) {
      e.preventDefault();
      this.reset();
    } else if (e.key === 'Enter' && this.open) {
      e.preventDefault();
      this._submitQuery();
    } else {
      super.onKeyDown(e);
    }
  }

  _toggleOpen() {
    if (this.hasAttribute('open') && this.open) { if (this._inp) this._inp.focus(); return; }   // the always-open bar never folds away
    this.open = !this.open;
    this.expSpr.target = this.open ? 1 : 0;
    foley.latchSlide();
    if (this.open) {
      this.ran = false;
      this.typeProgress = 0;
      this._lastCharCount = 0;
      this.metaEl.textContent = this.a('placeholder', 'search components…');
      if (this._inp) { this._inp.value = ''; this.query = ''; this._inp.focus(); }
      this.metaEl.setAttribute('fill', '#7A8392');
    } else {
      this.ran = false;
      this.typeProgress = 0;
      if (this._inp) this._inp.blur();
    }
  }

  _submitQuery() {
    if (!this.open) return;
    this.typeProgress = 1;
    this.ran = true;
    if (this._inp) { foley.piezoConfirm(); this.emit('search', { query: this.query }); this.kick(); return; }
    this.metaEl.textContent = '3 results · 12ms';
    this.metaEl.setAttribute('fill', '#26D172');
    foley.piezoConfirm();
    this.emit('search', { query: QUERY, results: 3 });
    this.kick();
  }

  play() {
    this.setHint(null, false);
    this.open = false;
    this.ran = false;
    this.typeProgress = 0;
    this._lastCharCount = 0;
    this.expSpr.snap(0);
    this.cmdSpr.snap(0);
    this.retSpr.snap(0);
    this._seq = 0.001;
    this._stage = 0;
    this.kick();
  }

  reset() {
    if (this._inp) this._inp.blur();
    this._seq = 0;
    this._stage = 0;
    this.open = false;
    this.ran = false;
    this.typeProgress = 0;
    this._lastCharCount = 0;
    this.expSpr.target = 0;
    this.cmdSpr.target = 0;
    this.retSpr.target = 0;
    this.kick();
  }

  stepFrame(dt) {
    if (this._seq > 0) {
      this._seq += dt;
      if (this._stage === 0 && this._seq >= 0.04) {
        this._stage = 1;
        this.cmdSpr.target = 1;
        foley.domeDown();
      } else if (this._stage === 1 && this._seq >= 0.2) {
        this._stage = 2;
        this.cmdSpr.target = 0;
        foley.domeUp();
        this._toggleOpen();
      } else if (this._stage === 2 && this._seq >= 1.12) {
        this._stage = 3;
        this.retSpr.target = 1;
        foley.domeDown();
      } else if (this._stage === 3 && this._seq >= 1.28) {
        this._stage = 4;
        this.retSpr.target = 0;
        foley.domeUp();
        this._submitQuery();
        this._seq = 0;
      }
    }

    const e = clamp(this.expSpr.step(dt), 0, 1.08);
    if (!this._inp && this.open && e > 0.65 && this.typeProgress < 1) {
      this.typeProgress = clamp(this.typeProgress + dt / 0.58, 0, 1);
      const count = Math.floor(this.typeProgress * QUERY.length);
      if (count > this._lastCharCount) {
        this._lastCharCount = count;
        foley.detentTick(count);
      }
    }

    const cp = clamp(this.cmdSpr.step(dt), -0.08, 1.12);
    const rp = clamp(this.retSpr.step(dt), -0.08, 1.12);

    // Symmetrical precision travel: left ⌘K pod (-136px), right ↵ pod (+136px)
    const wing = lerp(0, 136, e);
    this.cmdMod.setAttribute('transform', `translate(${(-wing).toFixed(2)} 0)`);
    this.retMod.setAttribute('transform', `translate(${wing.toFixed(2)} 0)`);
    const retVis = clamp((e - 0.1) / 0.4);
    this.retMod.setAttribute('opacity', retVis.toFixed(3));
    this.retMod.setAttribute('pointer-events', retVis > 0.6 ? 'auto' : 'none');
    this.bushingL.forEach((b) => b.setAttribute('opacity', clamp(e * 3).toFixed(3)));

    // Brushed stainless steel telescoping rods span tightly from left bushing to right bushing
    const railW = lerp(52, 240, e);
    const railX = CX - railW / 2;
    this.railsG.setAttribute('opacity', clamp(e * 2.5).toFixed(3));
    [this.railTop, this.railBot, this.railSh].forEach((el) => {
      el.setAttribute('x', railX.toFixed(1));
      el.setAttribute('width', railW.toFixed(1));
    });

    // Precision titanium cradle sits centered on twin rods with generous inner margin for loupe
    const cradleW = Math.max(0, lerp(0, 174, clamp((e - 0.14) / 0.86)));
    const cradleX = CX - cradleW / 2 + 1;
    const oledW = Math.max(0, cradleW - 10);
    const oledX = cradleX + 5;
    this.oledG.setAttribute('opacity', clamp((e - 0.14) / 0.36).toFixed(3));
    [this.cradleSh, this.cradleBody, this.cradleRim].forEach((el) => {
      el.setAttribute('x', cradleX.toFixed(1));
      el.setAttribute('width', cradleW.toFixed(1));
    });
    [this.oledBg, this.oledGlare, this.oledClip].forEach((el) => {
      el.setAttribute('x', oledX.toFixed(1));
      el.setAttribute('width', oledW.toFixed(1));
    });

    const shown = this._inp ? (this.query.length > 17 ? '…' + this.query.slice(-16) : this.query) : QUERY.slice(0, Math.round(this.typeProgress * QUERY.length));
    this.txtEl.textContent = shown;
    const cursorX = 157 + shown.length * 7.55;
    this.curEl.setAttribute('x', cursorX.toFixed(1));
    const blink = this.ran ? 0 : (Math.floor(this.t * 2.4) % 2 === 0 ? 1 : 0.2);
    this.curEl.setAttribute('opacity', (this.open ? blink : 0).toFixed(2));

    // Tactile keycap plunge + optical scale
    const cDy = cp * 3.0;
    const cSc = lerp(1, 0.985, clamp(cp));
    this.cmdCap.setAttribute('transform', `translate(210 ${(130 + cDy).toFixed(2)}) scale(${cSc.toFixed(4)}) translate(-210 -130)`);
    this.cmdInShadow.setAttribute('opacity', (clamp(cp) * 0.36).toFixed(3));

    const rDy = rp * 3.0;
    const rSc = lerp(1, 0.985, clamp(rp));
    this.retCap.setAttribute('transform', `translate(210 ${(130 + rDy).toFixed(2)}) scale(${rSc.toFixed(4)}) translate(-210 -130)`);
    this.retInShadow.setAttribute('opacity', (clamp(rp) * 0.34).toFixed(3));

    return (
      this._seq > 0 ||
      (this.open && !this.ran && !this._inp) || (this.open && !!this._inp) ||
      !this.expSpr.isSettled() ||
      !this.cmdSpr.isSettled() ||
      !this.retSpr.isSettled()
    );
  }
}

customElements.define('hw-search', HwSearch);

}
