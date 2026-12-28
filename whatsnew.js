/*
 * "You're on the new version": after each update goes live, a card shows once on this device (HOME, and
 * Shift Board for both codes, Luis asked Dec 27), with what changed and when it went live (Pacific). HOME calls
 * whatsNew() once it knows it is Luis, Shift Board once its code got through, with { only: /shift board/i } so
 * it lists only Shift Board changes (none: nothing shows, and the version counts as seen); it reads /whatsnew.json (releases.js) and remembers the newest
 * version shown in localStorage, so it shows again only after the next update. Shared by both pages, so it
 * brings its own look: the purple glass card of HOME and Shift Board.
 */
(function () {
  var KEY = 'seen-version', busy = false, done = false;
  var when = function (iso) {
    return new Date(iso).toLocaleString('en-US', { timeZone: 'America/Tijuana', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  };
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function style() {
    if (document.getElementById('wn-style')) return;
    var s = el('style'); s.id = 'wn-style';
    s.textContent = [
      '.wn { position: fixed; inset: 0; z-index: 60; display: grid; place-items: center; padding: calc(env(safe-area-inset-top, 0px) + 20px) 18px calc(env(safe-area-inset-bottom, 0px) + 20px);',
      '  background: rgba(8,5,18,0.55); -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); animation: wn-fade 220ms ease-out; touch-action: manipulation; }',
      '.wn-card { width: 100%; max-width: 380px; max-height: 100%; overflow: auto; padding: 22px 20px 18px; border-radius: 30px; color: #fff; text-align: left;',
      '  font: 16px/1.4 -apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", "Segoe UI", Roboto, sans-serif; letter-spacing: -0.01em;',
      '  background: linear-gradient(160deg, rgba(255,255,255,0.14), rgba(255,255,255,0.03) 62%), rgba(30,22,52,0.92); border: 1px solid rgba(255,255,255,0.14);',
      '  box-shadow: inset 0 1px 0 rgba(255,255,255,0.14), 0 24px 60px rgba(0,0,0,0.5); animation: wn-pop 260ms cubic-bezier(0.32, 0.72, 0, 1); }',
      '.wn-ic { width: 46px; height: 46px; border-radius: 50%; display: grid; place-items: center; background: rgba(48,209,88,0.18); border: 1px solid rgba(48,209,88,0.35); color: #30d158; }',
      '.wn-ic svg { width: 24px; height: 24px; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }',
      '.wn h2 { margin: 14px 0 0; font-size: 24px; font-weight: 700; letter-spacing: -0.02em; line-height: 1.15; }',
      '.wn-at { margin: 6px 0 0; font-size: 14px; color: rgba(221,214,254,0.66); }',
      '.wn-lbl { margin: 18px 0 6px; font-size: 12px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: rgba(221,214,254,0.55); }',
      '.wn-item { padding: 10px 0; }',
      '.wn-item + .wn-item { border-top: 1px solid rgba(255,255,255,0.09); }',
      '.wn-item b { display: block; font-size: 16px; font-weight: 700; }',
      '.wn-item p { margin: 3px 0 0; font-size: 15px; line-height: 1.4; color: rgba(245,243,255,0.82); }',
      '.wn-btn { display: block; width: 100%; margin-top: 14px; padding: 15px; border: 0; border-radius: 18px; background: #f5f3ff; color: #140f24; font: inherit; font-size: 17px; font-weight: 700; cursor: pointer; }',
      '.wn-btn:active { transform: scale(0.97); }',
      '.wn-btn:focus { outline: none; } .wn-btn:focus-visible { outline: 2px solid #b9a8ff; outline-offset: 2px; }',
      '@keyframes wn-fade { from { opacity: 0; } }',
      '@keyframes wn-pop { from { opacity: 0; transform: translateY(14px) scale(0.97); } }',
      '@media (prefers-reduced-motion: reduce) { .wn, .wn-card { animation: none; } }'
    ].join('\n');
    document.head.appendChild(s);
  }
  function show(d, list) {
    style();
    var box = el('div', 'wn'), card = el('div', 'wn-card');
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', 'wn-title');
    var ic = el('div', 'wn-ic'); ic.innerHTML = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
    var h = el('h2', '', 'You’re on the new version'); h.id = 'wn-title';
    card.appendChild(ic); card.appendChild(h);
    card.appendChild(el('p', 'wn-at', d.at ? 'Updated ' + when(d.at) : 'Version ' + d.v));
    if (list.length) {
      card.appendChild(el('p', 'wn-lbl', list.length > 1 ? 'What’s new' : 'What changed'));
      list.forEach(function (c) {
        var it = el('div', 'wn-item');
        it.appendChild(el('b', '', c.title));
        if (c.text) it.appendChild(el('p', '', c.text));
        card.appendChild(it);
      });
    }
    var ok = el('button', 'wn-btn', 'Got it'); ok.type = 'button';
    var close = function () { if (box.parentNode) box.parentNode.removeChild(box); document.removeEventListener('keydown', key); };
    var key = function (e) { if (e.key === 'Escape') close(); };
    ok.addEventListener('click', close);
    box.addEventListener('click', function (e) { if (e.target === box) close(); });
    document.addEventListener('keydown', key);
    card.appendChild(ok);
    box.appendChild(card);
    document.body.appendChild(box);
  }
  window.whatsNew = function (opt) {
    var only = opt && opt.only, key = (opt && opt.key) || KEY;
    if (busy || done) return;
    busy = true;
    fetch('/whatsnew.json', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      busy = false;
      if (!d || !d.v) return;
      done = true;
      var seen = 0;
      try { seen = Number(localStorage.getItem(key) || 0); } catch (e) { /* private mode: show it */ }
      if (seen >= d.v) return;
      try { localStorage.setItem(key, String(d.v)); } catch (e) { /* ignore */ }
      var list = (d.changes || []).filter(function (c) { return c.v > seen && c.v <= d.v && c.title && (!only || only.test(c.title + ' ' + (c.text || ''))); }).slice(0, 4);
      if (only && !list.length) return; // nothing new on this page
      show(d, list);
    }).catch(function () { busy = false; });
  };
})();
