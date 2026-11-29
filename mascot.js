'use strict';
/* A little robot buddy on the Home page. He sits on top of the widgets and waves now and then,
   jumps down from widget to widget, climbs back up the side, and says hello when you tap him.
   His chest light follows the server's health. */
(function () {
  var view = document.getElementById('view-home');
  if (!view) return;

  var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var BW = 54, BH = 67.5, SEAT = 60; // box size, and how far down from the top of the box his seat is

  var SVG =
    '<svg viewBox="0 0 120 150" aria-hidden="true">' +
    '<defs><linearGradient id="mcg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#d7dde5"/></linearGradient></defs>' +
    '<g class="mc-legs">' +
      '<g class="mc-leg l"><rect class="mc-o" x="38" y="120" width="19" height="26" rx="9.5"/></g>' +
      '<g class="mc-leg r"><rect class="mc-o" x="63" y="120" width="19" height="26" rx="9.5"/></g>' +
    '</g>' +
    '<path class="mc-o" d="M60 70 C90 70 96 96 92 116 C90 130 76 134 60 134 C44 134 30 130 28 116 C24 96 30 70 60 70 Z"/>' +
    '<g class="mc-arm l"><rect class="mc-o" x="14" y="84" width="16" height="30" rx="8"/><circle class="mc-o" cx="22" cy="112" r="8.8"/></g>' +
    '<g class="mc-arm r"><rect class="mc-o" x="90" y="84" width="16" height="30" rx="8"/><circle class="mc-o" cx="98" cy="112" r="8.8"/></g>' +
    '<circle class="mc-led" cx="60" cy="104" r="5"/>' +
    '<line class="mc-ln" x1="60" y1="21" x2="60" y2="11"/>' +
    '<circle class="mc-led" cx="60" cy="8" r="5.2"/>' +
    '<rect class="mc-o" x="20" y="20" width="80" height="58" rx="28"/>' +
    '<rect class="mc-vis" x="30" y="32" width="60" height="36" rx="17"/>' +
    '<g class="mc-eyes"><ellipse cx="48" cy="50" rx="5.2" ry="6.4"/><ellipse cx="72" cy="50" rx="5.2" ry="6.4"/></g>' +
    '<path class="mc-glint" d="M36 41 Q40 36 47 36"/>' +
    '</svg>';

  var root = document.createElement('button');
  root.type = 'button';
  root.className = 'mascot sit';
  root.hidden = true;
  root.setAttribute('aria-label', 'Say hello to the little robot');
  var bub = document.createElement('span');
  bub.className = 'mc-bub';
  bub.textContent = 'Hello!';
  var sq = document.createElement('span');
  sq.className = 'mc-sq';
  sq.innerHTML = SVG;
  root.appendChild(bub);
  root.appendChild(sq);
  view.appendChild(root);
  var eyes = sq.querySelector('.mc-eyes');

  var pos = { x: 0, y: 0 };
  var cur = null;        // { el, fx, ty } the widget he is sitting on
  var gen = 0;           // changes whenever his life loop must stop
  var busyUntil = 0;     // while greeting, he stays put
  var helloT = null, waveT = null;
  var KEY = 'claude-usage-buddy'; // 'hidden' when he was sent to hide
  function saved() { try { return localStorage.getItem(KEY) === 'hidden'; } catch (e) { return false; } }
  function save(on) { try { if (on) localStorage.setItem(KEY, 'hidden'); else localStorage.removeItem(KEY); } catch (e) {} }
  var dy = 0;            // extra drop below his seat while he hides behind a widget
  var wantHide = false, hiding = null, wake = false, lastTap = 0;

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function place() {
    root.style.transform = 'translate3d(' + pos.x.toFixed(1) + 'px,' + pos.y.toFixed(1) + 'px,0)';
    // while he hides, cut him off at the widget's top edge, so he looks like he is behind it (and stays tappable)
    if (dy > 0.5) root.style.clipPath = 'inset(0 0 ' + (BH - clamp(SEAT - dy, 0, BH)).toFixed(1) + 'px 0)';
    else if (root.style.clipPath) root.style.clipPath = '';
  }
  function pose(p) {
    root.classList.remove('sit', 'jump', 'climb', 'walk');
    root.classList.add(p);
  }
  function active() { return view.classList.contains('active') && !document.hidden; }

  /* The widgets he can sit on: fully on screen, clear of the status bar and the tab bar. */
  function cands() {
    var vr = view.getBoundingClientRect(), out = [];
    var all = view.querySelectorAll('.tile, .chip');
    for (var i = 0; i < all.length; i++) {
      var e = all[i];
      if (e.closest('[hidden]')) continue;
      var r = e.getBoundingClientRect();
      if (r.width < 90 || r.height < 40) continue;
      if (r.top < BH + 16 || r.top > window.innerHeight - 130) continue;
      if (r.left < -4 || r.right > window.innerWidth + 4) continue;
      out.push({ el: e, x: r.left - vr.left, w: r.width, h: r.height, top: r.top, left: r.left });
    }
    out.sort(function (a, b) { return a.top - b.top || a.left - b.left; });
    return out;
  }
  function seatFor(c, fx) {
    var vr = view.getBoundingClientRect(), r = c.el.getBoundingClientRect();
    return {
      x: clamp(r.left - vr.left + fx * r.width - BW / 2, -6, vr.width - BW + 6),
      y: r.top - vr.top - SEAT
    };
  }
  function sit(c, fx) {
    cur = { el: c.el, fx: fx, ty: c.top };
    var s = seatFor(c, fx);
    pos.x = s.x; pos.y = s.y;
    place();
    if (!hiding) root.classList.remove('gone');
  }

  /* Keep him on his widget while the page re-draws or scrolls. Returns false if he lost his seat. */
  function follow() {
    if (!cur) return false;
    if (!cur.el.isConnected) {
      var list = cands(), best = null, bd = 1e9;
      list.forEach(function (c) {
        var d = Math.abs(c.top - cur.ty) + Math.abs(c.left + c.w / 2 - (pos.x + BW / 2)) * 0.3;
        if (d < bd) { bd = d; best = c; }
      });
      if (!best || bd > 140) return false;
      cur.el = best.el;
    }
    var r = cur.el.getBoundingClientRect();
    if (r.top < BH + 10 || r.top > window.innerHeight - 100 || r.right < 10 || r.left > window.innerWidth - 10) return false;
    cur.ty = r.top;
    var vr = view.getBoundingClientRect();
    pos.x = clamp(r.left - vr.left + cur.fx * r.width - BW / 2, -6, vr.width - BW + 6);
    pos.y = r.top - vr.top - SEAT + dy;
    place();
    return true;
  }

  /* chest light mirrors the server */
  function led() {
    var s = window.dashSnapshot ? window.dashSnapshot() : null, c = '#2fd158';
    if (s) {
      c = s.ping === 'off' ? '#ff3b30' : s.server && s.server.errors > 0 ? '#ff8a5c' : s.ping === 'lag' ? '#ffcc1a' : s.ping === 'ok' ? '#2fd158' : '#9a9a9f';
    }
    root.style.setProperty('--mc-led', c);
  }
  function look() {
    var x = Math.round((Math.random() * 2 - 1) * 4), y = Math.round((Math.random() * 2 - 1) * 2);
    eyes.style.transform = 'translate(' + x + 'px,' + y + 'px)';
  }
  function wave(ms) {
    root.classList.remove('wave');
    void root.offsetWidth;
    root.classList.add('wave');
    clearTimeout(waveT);
    waveT = setTimeout(function () { root.classList.remove('wave'); }, ms || 2000);
  }

  /* tap: a big hello with his hand, a hop and a speech bubble */
  var HELLOS = ['Hello!', 'Hi there!', 'Hey!', 'Hello!'], helloN = 0;
  function hello() {
    var vr = view.getBoundingClientRect();
    bub.textContent = HELLOS[helloN++ % HELLOS.length];
    var cx = pos.x + BW / 2, shift = 0;
    if (cx - 46 < 6) shift = 6 - (cx - 46);
    else if (cx + 46 > vr.width - 6) shift = (vr.width - 6) - (cx + 46);
    root.style.setProperty('--bx', shift.toFixed(0) + 'px');
    busyUntil = Date.now() + 2700;
    root.classList.remove('wave', 'hello');
    void root.offsetWidth;
    root.classList.add('hello');
    clearTimeout(helloT);
    helloT = setTimeout(function () { root.classList.remove('hello'); }, 2600);
  }
  root.addEventListener('click', function () {
    var now = Date.now();
    if (hiding === 'peek') { wake = true; lastTap = 0; hello(); return; } // tap the peeking head: he pops out
    if (hiding) return;
    if (now - lastTap < 380) { // double tap: he ducks behind his widget
      lastTap = 0;
      wantHide = true;
      clearTimeout(helloT);
      root.classList.remove('hello');
      busyUntil = 0;
      return;
    }
    lastTap = now;
    hello();
  });

  /* movement: linear in x, with a bounce in y for jumps */
  function move(to, ms, arc, g) {
    return new Promise(function (done) {
      var x0 = pos.x, y0 = pos.y, t0 = performance.now();
      function step(now) {
        if (g !== gen) { done(); return; }
        var k = Math.min(1, (now - t0) / ms);
        pos.x = x0 + (to.x - x0) * k;
        pos.y = y0 + (to.y - y0) * k - (arc ? arc * 4 * k * (1 - k) : 0);
        place();
        if (k < 1) requestAnimationFrame(step); else done();
      }
      requestAnimationFrame(step);
    });
  }
  async function waitBusy(g) { while (g === gen && Date.now() < busyUntil) await sleep(150); }

  async function jumpTo(c, g) {
    await waitBusy(g);
    var fx = 0.22 + Math.random() * 0.56, to = seatFor(c, fx);
    var dx = to.x - pos.x, dy = to.y - pos.y, dist = Math.sqrt(dx * dx + dy * dy);
    root.style.setProperty('--tilt', clamp(dx / 40, -9, 9).toFixed(1) + 'deg');
    pose('jump');
    await move(to, clamp(480 + dist * 1.1, 600, 1150), 42 + Math.abs(dy) * 0.14, g);
    if (g !== gen) return;
    sit(c, fx);
    pose('sit');
    root.style.setProperty('--tilt', '0deg');
    root.classList.remove('land'); void root.offsetWidth; root.classList.add('land');
  }

  /* back to the top: walk to the left edge, climb up the side of the widgets, step onto the first one */
  async function climbTo(c, g) {
    await waitBusy(g);
    var edge = { x: -6, y: pos.y };
    pose('walk');
    await move(edge, clamp(Math.abs(pos.x + 6) * 6, 350, 1400), 0, g);
    if (g !== gen) return;
    var fx = 0.25 + Math.random() * 0.5, top = seatFor(c, fx);
    pose('climb');
    await move({ x: -6, y: top.y }, clamp(Math.abs(top.y - pos.y) * 9, 1000, 3400), 0, g);
    if (g !== gen) return;
    pose('walk');
    await move(top, clamp(Math.abs(top.x + 6) * 6, 350, 1200), 0, g);
    if (g !== gen) return;
    sit(c, fx);
    pose('sit');
  }

  function tweenDy(to, ms, g) {
    return new Promise(function (done) {
      var from = dy, t0 = performance.now();
      function step(now) {
        if (g !== gen) { done(); return; }
        var k = Math.min(1, (now - t0) / ms), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        dy = from + (to - from) * e;
        follow();
        if (k < 1) requestAnimationFrame(step); else done();
      }
      requestAnimationFrame(step);
    });
  }
  function unhide() {
    root.classList.remove('behind', 'tuck', 'peek', 'gone');
    dy = 0; hiding = null; wake = false; wantHide = false;
    root.style.clipPath = '';
  }

  /* double tap: he tucks in and slips down behind the widget, and he stays hidden, also the next time
     you open the app. Every half minute or so he peeks over the edge; tap his head to bring him back. */
  async function hideAway(g, instant) {
    wantHide = false;
    clearTimeout(helloT);
    root.classList.remove('hello', 'wave');
    busyUntil = 0;
    if (!instant) {
      var h = cur && cur.el.isConnected ? cur.el.getBoundingClientRect().height : 0;
      if (h < 80) { // too short to hide behind: hop onto a taller widget first
        var opts = cands().filter(function (c) { return c.h >= 80 && (!cur || c.el !== cur.el); });
        if (!opts.length) return;
        opts.sort(function (a, b) { return Math.abs(a.top - cur.ty) - Math.abs(b.top - cur.ty); });
        await jumpTo(opts[0], g);
        if (g !== gen) return;
      }
    }
    save(true);
    hiding = 'in';
    pose('sit');
    root.classList.add('tuck');
    if (instant) {
      root.classList.add('behind', 'gone');
      dy = SEAT + 6;
      follow();
    } else {
      await sleep(200);
      if (g !== gen) return;
      root.classList.add('behind');
      await tweenDy(SEAT + 6, 480, g);
      if (g !== gen) return;
      root.classList.add('gone');
    }
    while (g === gen && !wake) {
      var until = Date.now() + 25000 + Math.random() * 15000;
      while (g === gen && Date.now() < until && !wake) { await sleep(300); follow(); }
      if (g !== gen) return;
      if (wake || !follow()) continue; // lost his widget or it is off screen: skip this peek
      hiding = 'peek';
      root.classList.remove('gone');
      root.classList.add('peek');
      await tweenDy(22, 380, g);
      var t1 = Date.now() + 4200;
      while (g === gen && Date.now() < t1 && !wake) { await sleep(320); look(); follow(); }
      if (g !== gen) return;
      if (wake) break;
      await tweenDy(SEAT + 6, 380, g);
      root.classList.remove('peek');
      root.classList.add('gone');
      hiding = 'in';
    }
    if (g !== gen) return;
    save(false);
    await tweenDy(0, 420, g);
    unhide();
    pose('sit');
    wave(2000);
  }

  async function sitFor(g) {
    pose('sit');
    var t0 = Date.now(), total = 4500 + Math.random() * 4500, waveAt = 1400 + Math.random() * 2600, waved = false, lookAt = 0;
    while (g === gen && Date.now() - t0 < total) {
      await sleep(250);
      if (wantHide) return true;
      if (Date.now() < busyUntil) { t0 += 250; continue; }
      if (!follow()) return false;
      var el = Date.now() - t0;
      if (!waved && el > waveAt) { waved = true; wave(2000); }
      if (el > lookAt) { look(); led(); lookAt = el + 1400 + Math.random() * 1800; }
    }
    return true;
  }

  async function life(g) {
    await sleep(1200);
    var lateral = false;
    while (g === gen) {
      var list = cands();
      if (!list.length) { await sleep(700); continue; }
      if (!cur || !follow()) { // first time, or he lost his seat: pop onto a widget near the top
        var hide = saved(), pool = hide ? list.filter(function (c) { return c.h >= 80; }) : list;
        if (!pool.length) { await sleep(700); continue; } // sent to hide: wait for a widget tall enough
        var pick = pool[Math.floor(Math.random() * Math.min(2, pool.length))];
        sit(pick, 0.3 + Math.random() * 0.4);
        if (hide) { await hideAway(g, true); continue; }
        pose('sit');
        root.classList.remove('pop'); void root.offsetWidth; root.classList.add('pop');
      }
      if (wantHide) { await hideAway(g); continue; }
      var ok = await sitFor(g);
      if (g !== gen) return;
      if (wantHide) { await hideAway(g); continue; }
      if (!ok || reduce) continue;
      list = cands();
      var vr = view.getBoundingClientRect(), mine = cur.ty;
      var same = list.filter(function (c) { return Math.abs(c.top - mine) < 20 && Math.abs(c.left + c.w / 2 - (pos.x + vr.left + BW / 2)) > 50; });
      var below = list.filter(function (c) { return c.top > mine + 20; });
      var nextRowTop = below.length ? below[0].top : 0;
      below = below.filter(function (c) { return Math.abs(c.top - nextRowTop) < 20; });
      if (same.length && !lateral && Math.random() < 0.3) { lateral = true; await jumpTo(same[Math.floor(Math.random() * same.length)], g); }
      else if (below.length) { lateral = false; await jumpTo(below[Math.floor(Math.random() * below.length)], g); }
      else { lateral = false; await climbTo(list[0], g); }
    }
  }

  function start() {
    gen++;
    cur = null;
    unhide();
    root.classList.add('gone');
    root.hidden = false;
    pose('sit');
    led();
    life(gen);
  }
  function stop() { gen++; unhide(); root.hidden = true; root.classList.remove('hello', 'wave'); }
  function sync() { if (active()) { if (root.hidden) start(); } else if (!root.hidden) stop(); }

  new MutationObserver(sync).observe(view, { attributes: true, attributeFilter: ['class'] });
  document.addEventListener('visibilitychange', sync);
  window.addEventListener('resize', function () { if (!root.hidden) follow(); });
  sync();
})();
