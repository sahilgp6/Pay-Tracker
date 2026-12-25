/* Pay Tracker Lab build 116: Field hardware controls.
   An add-on layer. It never changes the app's own code paths: each control drives the app's existing select,
   checkbox, button or file input (which stay in the page, hidden), so the app's own handlers do the work.
   If this file or hw.js fails to load, or the controls are switched off in Setup, the app is exactly as before.
   Setup → Hardware controls turns them off (reloads the page) and turns the click sounds on or off. */

const B = new URL(import.meta.url).searchParams.get('b') || '';
const KEY = 'crewpaylog.lab.hw';
const store = (() => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { return {}; } })();
const opt = { on: store.on !== false, sound: store.sound !== false };
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(opt)); } catch (e) {} };
const PT = () => window.PTBridge || null;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const later = (ms, f) => setTimeout(() => { try { f(); } catch (e) { console.warn('field', e); } }, ms);
let foley = null;

/* ---------- styles ---------- */
const css = `
.hw-hid{display:none!important}
.hw-delay{padding:30px 14px;display:flex;justify-content:center;align-items:center}
#hwFade{position:fixed;inset:0;z-index:2147483000;background:#090b10;opacity:0;pointer-events:none;transition:opacity .36s cubic-bezier(.4,0,.2,1)}
#hwFade.on{opacity:1;pointer-events:auto}
.hw-delay .hw-dl{width:100%;max-width:360px;aspect-ratio:316/114;margin:0 auto;display:block;overflow:visible}
.hw-delay .hw-dlplain{display:block;width:100%;padding:14px;border:0;border-radius:12px;background:#9E2800;color:#fff;font:700 15px/1 inherit;letter-spacing:.12em}
.hw-c{display:block;-webkit-tap-highlight-color:transparent}
.hw-val{margin-left:8px;font-size:14px;font-weight:600;color:var(--text);vertical-align:middle}
.hw-rock{display:inline-block;vertical-align:middle;flex:0 0 120px;width:120px;min-width:120px;max-width:120px;height:52px;margin:2px 0}
.hw-chkrow{display:flex;align-items:center;gap:10px}
.hw-tabs{width:100%;max-width:440px;aspect-ratio:344/102;margin:4px 0 8px}
.hw-tabs.n2{max-width:330px}
.hw-slots{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 10px;margin:6px 0;width:100%;max-width:380px}
.hw-slots.one{grid-template-columns:minmax(0,1fr);max-width:220px}
.hw-slot.big{grid-column:1/-1;max-width:340px;width:100%;justify-self:center}
.hw-slot.big>i{font-size:14px;color:var(--text)}
.hw-roster{max-width:360px;margin:8px auto 4px}
.hw-pills{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;width:100%;max-width:320px;margin:2px auto 0}
.hw-pill{font:600 13px/1 Inter,system-ui,sans-serif;min-height:34px;padding:0 13px;border:0;border-radius:11px;background:var(--surface2,#ece6d9);color:var(--text);cursor:pointer;-webkit-tap-highlight-color:transparent}
.hw-pill[aria-pressed=true]{background:var(--fill,#1f3f6e);color:var(--onfill,#fff)}
.hw-pill:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.hw-slot{display:flex;flex-direction:column;align-items:center}
.hw-slot>hw-upload{width:100%;aspect-ratio:316/166}
.hw-slot>i{display:block;margin-top:-4px;text-align:center;font:600 12px/1.2 Inter,system-ui,sans-serif;font-style:normal;color:var(--muted)}
.hw-restore{width:100%;max-width:330px;aspect-ratio:316/160;margin:4px 0}
.hw-copy{width:190px;aspect-ratio:300/106;margin:6px 0 0}
.hw-search{width:100%;max-width:440px;aspect-ratio:372/94;margin:0 auto 6px}
.hw-fader{width:100%;max-width:460px;aspect-ratio:348/122;margin:4px 0}
.hw-read{font-variant-numeric:tabular-nums}
.hw-read b{font-family:var(--f-num,Fraunces,Georgia,serif);font-size:20px;color:var(--accent)}
.hw-dialbtn{flex:none;width:34px;height:34px;margin-left:6px;padding:0;border:1px solid var(--border);border-radius:50%;
  background:radial-gradient(circle at 50% 38%,#fff,#d9d5cc 70%,#bdb8ad);box-shadow:inset 0 0 0 3px rgba(255,255,255,.5),0 1px 2px rgba(0,0,0,.2);
  vertical-align:middle;cursor:pointer;position:relative}
.hw-dialbtn::after{content:"";position:absolute;left:50%;top:6px;width:6px;height:6px;margin-left:-3px;border-radius:50%;background:#FF5005}
.hw-numwrap{display:flex;align-items:center}
.hw-numwrap>input{flex:1;min-width:0}
.hw-ov{position:fixed;inset:0;z-index:9000;display:flex;align-items:flex-end;justify-content:center;background:rgba(10,12,16,.45);
  -webkit-tap-highlight-color:transparent}
.hw-pan{width:100%;max-width:560px;background:var(--surface,#fbf9f4);color:var(--text,#1b2230);border-radius:22px 22px 0 0;
  padding:18px 16px calc(env(safe-area-inset-bottom) + 18px);box-shadow:0 -8px 30px rgba(0,0,0,.25);max-height:88vh;overflow:auto}
.hw-pan h3{margin:0 0 4px;font-size:18px}
.hw-pan p{margin:0 0 8px;color:var(--muted,#5f6675);font-size:15px}
.hw-pan .hw-big{width:100%;max-width:420px;margin:6px auto 10px}
.hw-pan .btns{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap}
.hw-res{list-style:none;margin:8px 0;padding:0}
.hw-res li{border-top:1px solid var(--border,#e3dccd)}
.hw-res button{all:unset;box-sizing:border-box;display:flex;justify-content:space-between;gap:10px;width:100%;padding:12px 4px;cursor:pointer;font-size:15px}
.hw-res button:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
.hw-res small{color:var(--muted,#5f6675)}
@media (prefers-reduced-motion:reduce){.hw-ov{transition:none}}
`;
const st = document.createElement('style'); st.id = 'hwCss'; st.textContent = css; document.head.appendChild(st);

/* ---------- small helpers ---------- */
function mk(tag, attrs = {}, cls = '') {
  const el = document.createElement(tag);
  el.setAttribute('compact', '');
  for (const [k, v] of Object.entries(attrs)) if (v != null && v !== false) el.setAttribute(k, v === true ? '' : String(v));
  el.className = 'hw-c ' + cls;
  // a tap on a control is never also a tap on the row or card around it (labels are unhooked where a control sits in one)
  el.addEventListener('click', (e) => e.stopPropagation());
  // a drag on a control (the fader, the dial) is not a swipe to the next month
  for (const k of ['touchstart', 'touchmove', 'touchend']) el.addEventListener(k, (e) => e.stopPropagation(), { passive: true });
  return el;
}
const mark = (el) => { if (!el || el.dataset.hw) return false; el.dataset.hw = '1'; return true; };
// a control inside a <label> would also "click" the label's hidden input; point the label at nothing instead
const unhook = (lab) => { if (lab && lab.tagName === 'LABEL') lab.htmlFor = 'hw-none'; };
// show a rocker in its current position without the throw animation
function setRock(r, on) { if (!r.setChecked) return; r.setChecked(on, true); r.rockSpr.snap(on ? 1 : 0); r.ledSpr.snap(on ? 1 : 0); r.stepFrame(0.016); }
const fire = (el, type = 'change') => el.dispatchEvent(new Event(type, { bubbles: true }));
// synthetic click on an app control, passing our own guard and any confirm() it asks
let bypass = false;
function appClick(el) {
  if (!el) return;
  const oc = window.confirm;
  bypass = true; window.confirm = () => true;
  try { el.click(); } finally { window.confirm = oc; bypass = false; }
}
// click a data-* action that has no element on screen (go to a tab or month)
function appAction(attrs) {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'hw-hid';
  for (const [k, v] of Object.entries(attrs)) b.setAttribute(k, v);
  document.body.appendChild(b); appClick(b); b.remove();
}
const tabNow = () => { const p = PT(); return p ? p.tab() : ''; };

/* ---------- the sheet the guarded actions, dials and search results open in ---------- */
let ov = null;
function closeOv() { if (ov) { ov.remove(); ov = null; document.removeEventListener('keydown', ovKey, true); } }
function ovKey(e) { if (e.key === 'Escape') { e.stopPropagation(); closeOv(); } }
function openOv(title, text, body, buttons = []) {
  closeOv();
  ov = document.createElement('div'); ov.className = 'hw-ov';
  ov.innerHTML = `<section class="hw-pan" role="dialog" aria-modal="true" aria-label="${esc(title)}"><h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ''}<div class="hw-body"></div><div class="btns"></div></section>`;
  const bd = $('.hw-body', ov), bt = $('.btns', ov);
  if (body) bd.appendChild(body);
  for (const [label, fn, cls] of [...buttons, ['Cancel', closeOv, 'quiet']]) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ' + (cls || ''); b.textContent = label;
    b.addEventListener('click', () => fn()); bt.appendChild(b);
  }
  ov.addEventListener('click', (e) => { e.stopPropagation(); if (e.target === ov) closeOv(); });
  ['pointerdown', 'touchstart', 'keydown'].forEach((k) => ov.addEventListener(k, (e) => e.stopPropagation()));
  document.body.appendChild(ov);
  document.addEventListener('keydown', ovKey, true);
  return ov;
}

/* ---------- 1. Rocker switches for two-way choices ---------- */
const ROCK_SELECTS = [
  ['#p-regime', 'OLD', 'NEW', 'old', 'new'],
  ['#p-layoverExempt', 'TAXED', 'EXEMPT', '0', '1'],
  ['select[data-ef="cash"]', 'CTC', 'SALARY', '0', '1'],
];
function rockers(root) {
  for (const [sel, offL, onL, offV, onV] of ROCK_SELECTS) for (const s of $$(sel, root)) {
    if (!mark(s)) continue;
    const r = mk('hw-toggle', { off: offL, on: onL, haptic: true }, 'hw-rock');
    r.setAttribute('aria-label', (s.closest('label') ? s.closest('label').firstChild.textContent : '') + ' ' + offL + ' or ' + onL);
    unhook(s.closest('label'));
    const val = document.createElement('span'); val.className = 'hw-val'; val.textContent = (s.selectedOptions[0] || {}).text || '';
    s.after(r, val); s.classList.add('hw-hid');
    setRock(r, s.value === onV);
    r.addEventListener('change', (e) => {
      const o = [...s.options].find((x) => x.value === (e.detail.checked ? onV : offV)); if (o) val.textContent = o.text;
      later(260, () => { if (!s.isConnected) return; s.value = e.detail.checked ? onV : offV; fire(s); });
    });
  }
  const boxes = $$('input[type=checkbox][data-flag], input[type=checkbox][data-f="airspace"], input[type=checkbox][data-islk]', root);
  for (const c of boxes) {
    if (!mark(c)) continue;
    const r = mk('hw-toggle', { off: 'OFF', on: 'ON', haptic: true }, 'hw-rock');
    const lab = c.closest('label');
    r.setAttribute('aria-label', lab ? lab.textContent.trim() : 'Switch');
    unhook(lab);
    c.after(r); c.classList.add('hw-hid');
    if (lab) lab.classList.add('hw-chkrow');
    setRock(r, c.checked);
    r.addEventListener('change', (e) => later(260, () => { if (!c.isConnected) return; c.checked = e.detail.checked; fire(c); }));
  }
}

/* ---------- 2. Tab keys for the app's own button groups ---------- */
function bank(group, items, labelOf, isOn, n2) {
  if (!group || !mark(group) || !items.length) return;
  const labels = items.map(labelOf);
  const t = mk('hw-tabs', { labels: labels.join('|'), value: Math.max(0, items.findIndex(isOn)), haptic: true }, 'hw-tabs' + (n2 ? ' n2' : ''));
  t.setAttribute('aria-label', labels.join(', '));
  group.before(t); group.classList.add('hw-hid');
  t.addEventListener('select', (e) => later(220, () => { const b = items[e.detail.index]; if (b && b.isConnected) appClick(b); }));
}
function banks(root) {
  const ym = $$('[data-ymode]', root);
  if (ym.length === 2) bank(ym[0].parentElement, ym, (b) => b.textContent.trim(), (b) => !b.classList.contains('quiet'), true);
  const fc = $('.fchips', root);
  if (fc) { const it = $$('[data-filter]', fc); bank(fc, it, (b) => b.textContent.trim(), (b) => b.classList.contains('on')); }
  const rp = $$('[data-rpdfmode]', root);
  if (rp.length === 2) bank(rp[0].parentElement, rp, (b) => b.textContent.trim(), (b) => b.classList.contains('on'), true);
  // Pay and Year: Month / Year / Tax keys at the top
  const tab = tabNow(), v = $('#view');
  if ((tab === 'pay' || tab === 'year') && v && !$('.hw-paynav', v) && v.firstElementChild) {
    const t = mk('hw-tabs', { labels: 'Month|Year|Tax', value: tab === 'year' ? 1 : 0, haptic: true }, 'hw-tabs hw-paynav');
    t.setAttribute('aria-label', 'Pay: month, year or tax');
    t.dataset.hw = '1';
    v.prepend(t);
    t.addEventListener('select', (e) => later(220, () => {
      const i = e.detail.index;
      if (i === 1) { if (tabNow() !== 'year') appAction({ 'data-tab': 'year' }); return; }
      if (tabNow() !== 'pay') appAction({ 'data-tab': 'pay' });
      if (i === 2) later(380, () => { const h = $$('#view section.card h2').find((x) => x.textContent.trim() === 'Tax regime'); if (h) h.closest('section').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    }));
  }
}

/* ---------- 3. Slot loaders for the file inputs (and Paste roster) ---------- */
const canHand = (() => { try { return !!new DataTransfer().items; } catch (e) { return false; } })();
const FILES = { rosterFile: 'roster.ics', rosterPdf: 'roster.pdf', fbFile: 'fixed-block.pdf', qualsPdf: 'quals-card.pdf' };
function slotFor(input, cap) {
  const name = FILES[input.id];
  const u = mk('hw-upload', { pick: true, key: 'LOAD', file: name, size: input.accept.includes('pdf') ? 'PDF' : 'calendar', busy: 'READING', busykey: 'WAIT', done: 'HANDED OVER', donekey: 'DONE', haptic: true });
  u.setAttribute('aria-label', cap);
  u.addEventListener('pick', () => {
    if (!canHand) { input.click(); return; }
    // our own picker first, so the file can be seen going in; then the app's input gets the same file
    const p = document.createElement('input'); p.type = 'file'; p.accept = input.accept; p.className = 'hw-hid';
    document.body.appendChild(p);
    p.addEventListener('change', () => {
      const f = p.files && p.files[0]; p.remove(); if (!f) return;
      u.feed(f.name, f.size > 1048576 ? (f.size / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(f.size / 1024)) + ' KB');
      later(900, () => {
        u.finish('HANDED OVER');
        if (!input.isConnected) input = document.getElementById(input.id);
        if (!input) return;
        const dt = new DataTransfer(); dt.items.add(f); input.files = dt.files; fire(input);
      });
    }, { once: true });
    p.click();
  });
  return u;
}
// one grid of slots right after the row of buttons they stand in for
function slotGrid(row) {
  const nx = row.nextElementSibling;
  if (nx && nx.classList.contains('hw-slots')) return nx;
  const g = document.createElement('div'); g.className = 'hw-slots'; row.after(g); return g;
}
// The roster card: one big slot loader, and small tabs under it choosing what it loads (build 118)
const ROSTER_MODES = [
  { id: 'paste', tab: 'Paste roster', key: 'PASTE', file: 'Copy Roster', size: 'clipboard', busy: 'PASTING', done: 'PASTED' },
  // Paste PDF removed in build 145 (it did not work on iPhone); back with the native rebuild
  { id: 'ics', tab: '.ics file', key: 'LOAD', file: 'roster.ics', size: 'calendar', busy: 'READING', done: 'HANDED OVER' },
  { id: 'pdf', tab: 'Roster PDF', key: 'LOAD', file: 'roster.pdf', size: 'PDF', busy: 'READING', done: 'HANDED OVER' },
];
let rosterMode = 'paste';
function rosterLoader(pr) {
  const row = pr.parentElement;
  const ppdf = $('[data-pastepdf="#rosterPdf"]', row), ics = $('#rosterFile', row), pdf = $('#rosterPdf', row);
  const box = document.createElement('div'); box.className = 'hw-slot big hw-roster';
  const pills = document.createElement('div'); pills.className = 'hw-pills'; pills.setAttribute('role', 'group'); pills.setAttribute('aria-label', 'What to load');
  const avail = ROSTER_MODES.filter((m) => m.id === 'paste' || (m.id === 'pastepdf' && ppdf) || (m.id === 'ics' && ics) || (m.id === 'pdf' && pdf));
  if (!avail.find((m) => m.id === rosterMode)) rosterMode = 'paste';
  const build = () => {
    const m = avail.find((x) => x.id === rosterMode);
    let u;
    if (m.id === 'ics' || m.id === 'pdf') u = slotFor(m.id === 'ics' ? ics : pdf, m.tab);
    else {
      u = mk('hw-upload', { pick: true, haptic: true });
      u.addEventListener('pick', () => { u.feed(m.file, m.size); later(1100, () => u.finish(m.done)); appClick(m.id === 'paste' ? pr : ppdf); });
    }
    for (const [k, v] of Object.entries({ key: m.key, file: m.file, size: m.size, busy: m.busy, done: m.done, busykey: 'WAIT', donekey: 'DONE' })) u.setAttribute(k, v);
    u.setAttribute('aria-label', m.tab);
    const old = $('hw-upload', box); old ? old.replaceWith(u) : box.prepend(u);
    for (const b of pills.children) b.setAttribute('aria-pressed', String(b.dataset.m === rosterMode));
  };
  pills.style.gridTemplateColumns = `repeat(${Math.min(avail.length, 3)},minmax(0,1fr))`;
  pills.innerHTML = avail.map((m) => `<button type="button" class="hw-pill" data-m="${m.id}">${esc(m.tab)}</button>`).join('');
  pills.addEventListener('click', (e) => {
    e.stopPropagation();
    const b = e.target.closest('.hw-pill'); if (!b || b.dataset.m === rosterMode) return;
    rosterMode = b.dataset.m; if (foley) foley.toggleThrow(true); build();
  });
  box.appendChild(pills);
  build();
  row.after(box);
  for (const el of [pr, ppdf, $('label[for="rosterFile"]', row), $('label[for="rosterPdf"]', row)]) if (el) el.classList.add('hw-hid');
  if (!$(':scope > :not(.hw-hid):not(input)', row)) row.classList.add('hw-hid');
  if (ics) mark(ics); if (pdf) mark(pdf);
}
function slots(root) {
  const pr = $('#pasteRoster', root);
  if (pr && mark(pr)) rosterLoader(pr);
  for (const id of Object.keys(FILES)) {
    const input = $('#' + id, root); if (!input || !mark(input)) continue;
    const lab = $(`label[for="${id}"]`, root); if (!lab) continue;
    const cap = lab.textContent.trim();
    const box = document.createElement('div'); box.className = 'hw-slot';
    box.appendChild(slotFor(input, cap));
    const i = document.createElement('i'); i.textContent = cap; box.appendChild(i);
    const g = slotGrid(lab.parentElement); g.appendChild(box);
    g.classList.toggle('one', g.children.length === 1);
    lab.classList.add('hw-hid');
  }
}

/* ---------- 4. Restore from file behind a flip guard ---------- */
function restore(root) {
  const input = $('#restoreFile', root), lab = $('label[for="restoreFile"]', root);
  if (!input || !lab || !mark(input)) return;
  const d = mk('hw-deploy', { key: 'RESTORE', idle: 'Backup file', idlesub: 'replaces all data', ready: 'Replace all data?', readysub: 'press to choose', done: 'Choose the file', donesub: 'or cancel', livetag: 'OPEN' }, 'hw-restore');
  d.setAttribute('aria-label', 'Restore from file: lift the guard, then press Restore');
  d.addEventListener('deploy', (e) => {
    if (!e.detail.deployed) return;
    input.click();   // still inside the finger's tap, so the file picker may open
    later(6000, () => { if (!d.isConnected) return; d.deployed = false; d.guardOpen = false; d.guardSpr.target = 0; d.ledSpr.target = 0; d._updateReadout(); d.kick(); });
  });
  lab.closest('.btns') ? lab.closest('.btns').after(d) : lab.after(d);
  lab.classList.add('hw-hid');
}

/* ---------- 4b. Delay: a red guarded DELAY switch on Flights opens the Delay page (Pixel War games) ---------- */
function delayPanel(root) {
  const pr = $('#pasteRoster', root); const rc = pr && pr.closest('section');
  if (!rc || (rc.previousElementSibling && rc.previousElementSibling.classList.contains('hw-delay'))) return;
  // a smooth hand-over: the app dims to the Delay page's black, then the page fades in from it
  const go = () => {
    let v = $('#hwFade');
    if (!v) { v = document.createElement('div'); v.id = 'hwFade'; document.body.appendChild(v); }
    requestAnimationFrame(() => requestAnimationFrame(() => v.classList.add('on')));
    later(380, () => { location.href = `delay/index.html?b=${B}`; });
  };
  const sec = document.createElement('section'); sec.className = 'card hw-delay'; sec.dataset.hw = '1';
  sec.setAttribute('aria-label', 'Delay');
  if (opt.on && foley) {
    const d = mk('hw-deploy', { key: 'DELAY', idle: 'Delayed?', idlesub: 'lift the guard', ready: 'Play games?', readysub: 'press DELAY', done: 'Clear to play', donesub: '5 games', livetag: 'GAMES', haptic: true, crop: '52 80 316 114' }, 'hw-dl');
    d.setAttribute('aria-label', 'Delay games: lift the guard, then press Delay');
    d.addEventListener('deploy', (e) => { if (!e.detail.deployed) return; later(420, go);
      later(2500, () => { if (!d.isConnected) return; d.deployed = false; d.guardOpen = false; d.guardSpr.target = 0; d.ledSpr.target = 0; d._updateReadout(); d.kick(); }); });
    sec.appendChild(d);
  } else {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'hw-dlplain'; b.textContent = 'DELAY';
    b.addEventListener('click', (e) => { e.stopPropagation(); go(); });
    sec.appendChild(b);
  }
  rc.before(sec);
}

/* ---------- 5. Hold-to-remove and flip-guard sheets in front of the app's remove buttons ---------- */
const HOLD_SEL = '[data-del],[data-exdel],[data-qxdel],[data-qadel],[data-delsby],[data-cdel]';
const GUARD_SEL = '[data-fbdel],[data-hide]';
function rowText(t) {
  const r = t.closest('tr,.srow,.item,.qrow,li,section');
  if (!r) return '';
  if (t.dataset.fbdel && r.cells) return r.cells[0].innerText.split('\n')[0].replace(/\s+/g, ' ').trim();
  const txt = $$('input,select', r).map((x) => x.tagName === 'SELECT' ? (x.selectedOptions[0] || {}).text : x.value).filter(Boolean).join(' · ');
  return (txt || r.textContent || '').replace(/🔽/g, '').replace(/\s+/g, ' ').replace(/×\s*Remove/g, '').trim().slice(0, 90);
}
function holdTitle(t) {
  const d = t.dataset;
  if (d.del) return { sectors: 'Remove this sector?', dom: 'Remove this layover?', intl: 'Remove this layover?', train: 'Remove this training?' }[d.del] || 'Remove this?';
  if (d.qadel) return `Stop tracking ${d.qadel}?`;
  if (d.delsby) return 'Delete this standby?';
  if (d.exdel || d.cdel) return 'Remove this pay component?';
  return 'Remove this?';
}
document.addEventListener('click', (e) => {
  if (!opt.on || bypass || !e.isTrusted || !window.customElements.get('hw-hold')) return;
  const t = e.target.closest && e.target.closest(HOLD_SEL + ',' + GUARD_SEL);
  if (!t || t.closest('.hw-ov')) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const guard = t.matches(GUARD_SEL);
  const holder = document.createElement('div');
  if (guard) {
    const fb = !!t.dataset.fbdel;
    const g = mk('hw-deploy', { key: fb ? 'DELETE' : 'REMOVE', idle: fb ? 'Fixed block list' : 'Duty entry', idlesub: 'guarded', ready: fb ? 'Delete the list?' : 'Remove from Duty?', readysub: 'press to confirm', done: fb ? 'Deleted' : 'Removed', donesub: 'closing', livetag: 'DONE' }, 'hw-big');
    g.style.aspectRatio = '316/160';
    holder.appendChild(g);
    g.addEventListener('deploy', (ev) => { if (ev.detail.deployed) later(520, () => { closeOv(); appClick(t); }); });
    openOv(fb ? 'Delete this fixed block list?' : 'Remove this from the Duty tab?',
      fb ? `${rowText(t)}. Sectors it covered go back to the planned block or an earlier list. Lift the guard, then press Delete.`
        : 'It stops counting in the FDTL checks. Your Flight log and pay are not changed, and you can restore it from this day. Lift the guard, then press Remove.', holder);
  } else {
    const h = mk('hw-hold', { label: 'HOLD', sub: 'to remove', done: 'REMOVED', donesub: '', haptic: true }, 'hw-big');
    h.style.aspectRatio = '328/122';
    holder.appendChild(h);
    h.addEventListener('delete', () => later(480, () => { closeOv(); appClick(t); }));
    openOv(holdTitle(t), (rowText(t) ? rowText(t) + '. ' : '') + 'Press and hold until the needle reaches the end.', holder);
  }
}, true);

/* ---------- 6. Dials for whole-number fields ---------- */
const DIALS = [
  ['#p-fleetAvg, #p-fleetAvg2', 20, 120, 1, 'h', 'Fleet average', 'Hours per month a training day is based on.'],
  ['input[data-f="nights"]', 0, 30, 1, 'nts', 'Nights', ''],
  ['input[data-f="days"]', 0, 31, 1, 'days', 'Training days', ''],
  ['input[data-f="fixed"][data-hm]', 0, 900, 1, 'hm', 'Block time', 'Turn a minute at a time, or tap − and +.'],
];
function parseHM(v) { const m = String(v || '').trim().match(/^(\d{1,3})[:h. ]?(\d{2})?$/); if (!m) return 0; return m[2] != null ? (+m[1]) * 60 + (+m[2]) : (+m[1]); }
function dials(root) {
  for (const [sel, min, max, step, unit, title, text] of DIALS) for (const inp of $$(sel, root)) {
    if (!mark(inp)) continue;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'hw-dialbtn'; b.setAttribute('aria-label', 'Set ' + title + ' with a dial');
    const wrap = inp.parentElement;
    if (wrap && wrap.tagName !== 'LABEL' && wrap.tagName !== 'TD') { inp.after(b); } else {
      const w = document.createElement('span'); w.className = 'hw-numwrap'; inp.before(w); w.append(inp, b);
    }
    b.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const cur = unit === 'hm' ? parseHM(inp.value) : Math.round(parseFloat(String(inp.value).replace(/,/g, '')) || 0);
      const s = mk('hw-stepper', { min, max, step, unit, value: Math.max(min, Math.min(max, cur)), tag: unit === 'hm' ? 'BLOCK' : title.split(' ')[0].toUpperCase().slice(0, 5) }, 'hw-big');
      s.style.aspectRatio = '324/122';
      let val = cur;
      s.addEventListener('change', (ev) => { val = ev.detail.value; });
      openOv(title, text, s, [['Set', () => {
        closeOv();
        const el = inp.isConnected ? inp : (inp.id && document.getElementById(inp.id)); if (!el) return;
        el.value = unit === 'hm' ? `${Math.floor(val / 60)}:${String(val % 60).padStart(2, '0')}` : String(val);
        fire(el, 'input'); fire(el, 'change');
      }]]);
    });
  }
}

/* ---------- 7. What-if faders on the Pay screen ---------- */
function bandsPay(r, H) { const bands = [[40, 70, r[1]], [70, 80, r[2]], [80, 90, r[3]], [90, Infinity, r[4]]]; let p = 0; for (const [lo, hi, rate] of bands) p += Math.max(0, Math.min(H, hi) - lo) * rate; return p; }
function faders(root) {
  const p = PT(); if (!p || tabNow() !== 'pay' || p.isRecorded(p.cur())) return;
  const v = $('#view'); if (!v || $('.hw-whatif', v)) return;
  const k = p.calc(); const prof = p.profile();
  const payCard = $$('#view section.card h2').find((h) => / pay$/.test(h.textContent.trim()));
  if (payCard) {
    const sec = document.createElement('section'); sec.className = 'card hw-whatif'; sec.dataset.hw = '1';
    sec.innerHTML = `<h2>What if</h2><div class="hw-read" aria-live="polite"></div>`;
    const read = $('.hw-read', sec);
    const H0 = Math.round(k.H);
    const f = mk('hw-slider', { min: 0, max: 120, step: 1, unit: 'h', value: H0 }, 'hw-fader');
    f.setAttribute('aria-label', 'Hours this month');
    const show = (H) => {
      const add = bandsPay(k.r, H), gross = k.gross - k.addFly + add;
      const cl = k.lease && k.lease.on && k.lease.fbp > 0 ? k.lease : null;
      const ex = prof.layoverExempt ? k.dom : 0;
      const ann = cl ? Math.max(0, (gross - ex - cl.fbp + cl.perk) * 12) : (gross - ex) * 12;
      const tax = prof.regime === 'old' ? p.taxOld(ann - 50000 - 2500 - (+prof.oldDeductions || 0)) : p.taxNew(ann - 75000);
      const net = gross - (cl ? cl.carCost : 0) - tax / 12 - k.pfEe - k.pt, dn = net - k.net;
      read.innerHTML = `At <b>${H} h</b> (now ${H0} h): flying pay ${p.inr(add)}, take-home about <b>${p.inr(net)}</b>${Math.abs(dn) >= 1 ? ` <span class="${dn > 0 ? 'up' : 'down'}">(${dn > 0 ? '+' : '−'}${p.inr(Math.abs(dn))})</span>` : ''}`;
    };
    f.addEventListener('change', (e) => show(e.detail.value));
    sec.insertBefore(f, read); show(H0);
    payCard.closest('section').after(sec);
  }
  const taxH = $$('#view section.card h2').find((h) => h.textContent.trim() === 'Tax regime');
  if (taxH && !$('.hw-dedfader', v)) {
    const sec = taxH.closest('section');
    const wrap = document.createElement('div'); wrap.className = 'hw-dedfader'; wrap.dataset.hw = '1';
    wrap.innerHTML = `<p class="note">Old-regime deductions what-if:</p><div class="hw-read" aria-live="polite"></div>`;
    const read = $('.hw-read', wrap);
    const d0 = Math.min(1000000, +prof.oldDeductions || 0);
    const f = mk('hw-slider', { min: 0, max: 1000000, step: 10000, unit: 'inr', value: d0 }, 'hw-fader');
    f.setAttribute('aria-label', 'Old-regime deductions per year');
    let even = null; for (let d = 0; d <= 1000000; d += 10000) if (p.taxOld(k.annual - 52500 - d) <= k.taxN) { even = d; break; }
    const show = (d) => {
      const o = p.taxOld(k.annual - 52500 - d);
      const tail = k.taxN <= 0 ? 'No income tax either way at this pay.' : even == null ? 'The new regime stays lower up to ₹10 lakh.' : `The old regime wins from about ${p.inr(even)}.`;
      read.innerHTML = `With ${p.inr(d)} of deductions: old regime <b>${p.inr(o / 12)}</b> a month, new regime ${p.inr(k.taxN / 12)}. ${tail}`;
    };
    f.addEventListener('change', (e) => show(e.detail.value));
    wrap.insertBefore(f, read); show(d0);
    const note = $('p.note', sec); (note || taxH).before(wrap);
  }
}

/* ---------- 8. Copy keys ---------- */
function copyKey(where, label, fn, after = true) {
  const c = mk('hw-copy', { label, done: 'Copied', haptic: true }, 'hw-copy');
  c.setAttribute('aria-label', label);
  c.valueFn = fn;
  after ? where.after(c) : where.appendChild(c);
  return c;
}
function copies(root) {
  const p = PT(); if (!p) return;
  const tab = tabNow();
  if (tab === 'pay' && !p.isRecorded(p.cur())) {
    const h = $$('#view section.card h2').find((x) => / pay$/.test(x.textContent.trim()));
    const sec = h && h.closest('section');
    if (sec && mark(sec)) copyKey(sec, 'Copy summary', () => {
      const k = p.calc(), ym = p.cur();
      return [`Pay, ${p.ymLabel(ym)}`, `Paid block ${p.hm(k.opMin)}${k.dhMin ? ` · SOD ${p.hm(k.dhMin)}` : ''}`,
        `Flying allowance ${p.inr(k.addFly)}`, k.dom ? `Domestic layovers ${p.inr(k.dom)} (${k.domNights} nights)` : '',
        `Gross ${p.inr(k.gross)}`, `TDS ${p.inr(k.tds)} · PF ${p.inr(k.pfEe)} · PT ${p.inr(k.pt)}`, `Take-home ${p.inr(k.net)} (estimate)`].filter(Boolean).join('\n');
    }, false);
  }
  if (tab === 'log') {
    const h = $$('#view section.card h2').find((x) => x.textContent.trim() === 'Sectors');
    const sec = h && h.closest('section');
    if (sec && mark(sec) && ((p.months()[p.cur()] || {}).sectors || []).length) copyKey(sec, 'Copy log', () => {
      const m = p.months()[p.cur()] || { sectors: [] };
      const rows = [...m.sectors].sort((a, b) => (a.date || '').localeCompare(b.date || '')).map((s) => [s.date, s.flt || '', `${s.from || ''}-${s.to || ''}`, s.kind === 'dh' || s.kind === 'dhx' ? 'DH' : '', p.hm(+s.fixed || +s.actual || 0)].filter(Boolean).join('  '));
      return [`Flight log, ${p.ymLabel(p.cur())}`, ...rows].join('\n');
    }, false);
  }
  if (tab === 'duty') {
    const sec = $('#view .daynav ~ section.card');
    if (sec && mark(sec)) copyKey(sec, 'Copy day', () => sec.innerText.replace(/\n{3,}/g, '\n\n').trim(), false);
  }
  for (const card of $$('.mx-card', root)) {
    if (!$('pre.mx-raw', card) || !mark(card)) continue;
    copyKey(card, 'Copy METAR', () => {
      const stn = ($('.mx-head b', card) || {}).textContent || '';
      return [stn, ...$$('pre.mx-raw', card).map((x) => x.dataset.type || x.textContent).filter(Boolean)].join('\n');
    }, false);
  }
}

/* ---------- 9. Search ---------- */
function searchLog(q) {
  const p = PT(); if (!p || typeof q !== 'string') return [];
  q = q.trim().toUpperCase(); if (!q) return [];
  const out = [];
  const ms = p.months();
  for (const ym of Object.keys(ms)) for (const s of (ms[ym].sectors || [])) {
    const hay = [s.flt, s.from, s.to, `${s.from}-${s.to}`, s.date, s.reg].filter(Boolean).join(' ').toUpperCase();
    if (hay.includes(q)) out.push({ ym, s });
  }
  return out.sort((a, b) => (b.s.date || '').localeCompare(a.s.date || ''));
}
function searches(root) {
  const p = PT(); if (!p) return;
  if (tabNow() === 'log') {
    const v = $('#view'); const first = v && v.firstElementChild;
    if (first && !$('.hw-logsearch', v)) {
      const s = mk('hw-search', { live: true, open: true, key: 'Search', caps: 'characters', placeholder: 'flight, station, date…' }, 'hw-search hw-logsearch');
      s.setAttribute('aria-label', 'Search your flights');
      s.dataset.hw = '1';
      s.addEventListener('input', (e) => { if (!e.detail || typeof e.detail.query !== 'string') return; const n = searchLog(e.detail.query).length; s.setMeta(e.detail.query ? `${n} sector${n === 1 ? '' : 's'} · ↵ to list` : 'flight, station, date…', n > 0); });
      s.addEventListener('search', (e) => {
        if (!e.detail || typeof e.detail.query !== 'string') return;
        const res = searchLog(e.detail.query);
        const ul = document.createElement('ul'); ul.className = 'hw-res';
        ul.innerHTML = res.slice(0, 60).map((r, i) => `<li><button type="button" data-i="${i}"><span>${esc(r.s.date || '')} · ${esc(r.s.flt || '')} ${esc(r.s.from || '')}–${esc(r.s.to || '')}</span><small>${esc(p.ymLabel(r.ym))}</small></button></li>`).join('') || '<li><p>No sectors match.</p></li>';
        ul.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-i]'); if (!b) return; const r = res[+b.dataset.i]; closeOv(); appAction({ 'data-month': r.ym }); });
        openOv(`“${e.detail.query}”`, res.length > 60 ? `${res.length} sectors; the newest 60 are listed.` : `${res.length} sector${res.length === 1 ? '' : 's'}. Tap one to open its month.`, ul);
      });
      v.prepend(s);
    }
  }
  const qa = $('.qadd', root), qi = $('#qAeroNew', root), qb = $('#qAeroAdd', root);
  if (qa && qi && qb && mark(qa)) {
    const s = mk('hw-search', { live: true, open: true, key: 'Search', placeholder: 'ICAO to track…' }, 'hw-search');
    s.setAttribute('aria-label', 'Add an aerodrome by ICAO code');
    s.addEventListener('input', (e) => { if (!e.detail || typeof e.detail.query !== 'string') return; const q = e.detail.query.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); s.setMeta(q.length === 4 ? `↵ to track ${q}` : 'type the 4-letter code', q.length === 4); });
    s.addEventListener('search', (e) => {
      if (!e.detail || typeof e.detail.query !== 'string') return;
      const q = e.detail.query.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); if (q.length !== 4) return;
      const inp = document.getElementById('qAeroNew'), btn = document.getElementById('qAeroAdd'); if (!inp || !btn) return;
      inp.value = q; fire(inp, 'input'); appClick(btn);
    });
    qa.before(s); qa.classList.add('hw-hid');
  }
}

/* ---------- Setup card: the off switch and the click sounds ---------- */
function setupCard() {
  if (tabNow() !== 'setup') return;
  const v = $('#view'); if (!v || $('#hwSetup', v)) return;
  const sec = document.createElement('section'); sec.className = 'card'; sec.id = 'hwSetup'; sec.dataset.hw = '1';
  sec.innerHTML = `<h2>Hardware controls</h2>
    <label class="chk"><input type="checkbox" id="hwOn"${opt.on ? ' checked' : ''}> Use hardware controls</label>
    <label class="chk"><input type="checkbox" id="hwSound"${opt.sound ? ' checked' : ''}${opt.on ? '' : ' disabled'}> Click sounds</label>`;
  ['change', 'click', 'input'].forEach((k) => sec.addEventListener(k, (e) => {
    if (!e.target.closest('#hwOn,#hwSound')) return;
    e.stopPropagation();
    if (k !== 'change') return;
    if (e.target.id === 'hwOn') { opt.on = e.target.checked; save(); location.reload(); }
    if (e.target.id === 'hwSound') { opt.sound = e.target.checked; save(); if (foley) foley.muted = !opt.sound; }
  }));
  v.appendChild(sec);
}

/* ---------- run after every render ---------- */
const STEPS = [rockers, banks, slots, restore, dials, faders, copies, searches];
function enhance() {
  try { setupCard(); } catch (e) { console.warn('field setup', e); }
  try { delayPanel(document); } catch (e) { console.warn('field delay', e); }
  if (!opt.on || !foley) return;
  for (const f of STEPS) { try { f(document); } catch (e) { console.warn('field', f.name, e); } }
}
let busy = false;
const mo = new MutationObserver(() => { if (busy) return; busy = true; try { enhance(); } finally { busy = false; mo.takeRecords(); } });

addEventListener('pageshow', (e) => { if (e.persisted) { const v = $('#hwFade'); if (v) v.remove(); } });
function start() {
  mo.observe(document.body, { childList: true, subtree: true });
  enhance();
}
if (opt.on) {
  import(`./hw.js?b=${B}`).then((m) => {
    foley = m.foley; foley.muted = !opt.sound;
    try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch (e) {}   // follow the ring/silent switch
    start();
  }).catch((e) => { console.warn('hardware controls did not load', e); opt.on = false; start(); });
} else start();
