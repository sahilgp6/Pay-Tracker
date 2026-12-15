/* Delay mode: pages fade in from black and fade out to black before a link is followed, so moving between the app,
   the Delay page and a game is smooth. Coming back with the browser's back gesture shows the page again at once. */
(() => {
  const d = document.documentElement;
  d.style.background = '#090b10';
  const css = document.createElement('style');
  css.textContent = 'body{opacity:0;transition:opacity .38s cubic-bezier(.2,.8,.2,1)}html.fd-in body{opacity:1}html.fd-out body{opacity:0;transition-duration:.26s}';
  document.head.appendChild(css);
  const show = () => { d.classList.remove('fd-out'); requestAnimationFrame(() => requestAnimationFrame(() => d.classList.add('fd-in'))); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show); else show();
  addEventListener('pageshow', (e) => { if (e.persisted) { d.classList.remove('fd-out'); d.classList.add('fd-in'); } });
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a || a.target || a.hasAttribute('download') || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    d.classList.add('fd-out');
    setTimeout(() => { location.href = a.href; }, 260);
  });
})();

/* iPhone: stop double-tap zoom and pinch zoom on every Delay page */
(() => {
  let last = 0;
  document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('touchend', (e) => {
    const now = Date.now();
    if (e.cancelable && now - last < 350 && !(e.target.closest && e.target.closest('a[href]'))) e.preventDefault();
    last = now;
  }, { passive: false });
})();
