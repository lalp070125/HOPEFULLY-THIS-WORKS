'use strict';
/* System page: an n8n-style map of how the dashboard connects, with live status.
   Blocks are nodes (icon + caption), cables carry little moving dots when both ends are live.
   The whole map is drawn on a fixed canvas and scaled to the screen width, so it always fits the phone. Tap a block to open its page.
   Live data comes from app.js through window.dashSnapshot(). */
(function () {
  var view = document.getElementById('view-system');
  if (!view) return;

  var W = 360, H = 660; // design size; scaled to the panel width

  var ICON = {
    phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
    claude: '<path d="M12 3v5M12 16v5M3 12h5M16 12h5M6 6l3 3M15 15l3 3M18 6l-3 3M9 15l-3 3"/>',
    agents: '<rect x="5" y="8" width="14" height="11" rx="3"/><path d="M12 8V5M9 13h.01M15 13h.01M9.5 16.5h5"/><circle cx="12" cy="4" r="1"/>',
    watch: '<path d="M3 12h4l2-5 4 10 2-5h6"/>',
    bolt: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>',
    server: '<path d="M4 5h16v6H4zM4 13h16v6H4z"/><path d="M8 8h.01M8 16h.01"/>',
    home: '<path d="M4 11l8-7 8 7v9H4z"/><path d="M10 20v-5h4v5"/>',
    bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
    cloud: '<path d="M7 18a4 4 0 0 1-.6-7.96A5.5 5.5 0 0 1 17 9.5a4.2 4.2 0 0 1 0 8.5z"/>',
    train: '<path d="M6 17V7a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v10zM9 21l-1-4M15 21l1-4M9 10h6M4 17h16"/>',
    bell: '<path d="M6 9a6 6 0 0 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9z"/><path d="M10 19a2 2 0 0 0 4 0"/>'
  };

  /* Blocks. cx/cy = center of the icon box, s = box size, cw = caption width, g = group (colors the icon), go = tab it opens. */
  var NODES = [
    { id: 'phone',    cx: 48,  cy: 96,  s: 52, cw: 92, g: 'in',   icon: 'phone',  name: 'This app', go: 'home' },
    { id: 'claude',   cx: 48,  cy: 216, s: 52, cw: 92, g: 'in',   icon: 'claude', name: 'Claude',   go: 'stats' },
    { id: 'agents',   cx: 48,  cy: 336, s: 52, cw: 92, g: 'in',   icon: 'agents', name: 'Agents',   go: 'projects' },
    { id: 'watch',    cx: 48,  cy: 456, s: 52, cw: 92, g: 'in',   icon: 'watch',  name: 'Watch',    go: 'stats' },
    { id: 'shortcut', cx: 48,  cy: 576, s: 52, cw: 92, g: 'in',   icon: 'bolt',   name: 'Shortcut', go: 'stats' },
    { id: 'server',   cx: 180, cy: 336, s: 68, cw: 100, g: 'core', icon: 'server', name: 'Server',   go: 'stats' },
    { id: 'hubspace', cx: 312, cy: 156, s: 52, cw: 92, g: 'out',  icon: 'home',   name: 'Hubspace', go: 'lights' },
    { id: 'weather',  cx: 312, cy: 276, s: 52, cw: 92, g: 'out',  icon: 'cloud',  name: 'Weather',  go: 'weather' },
    { id: 'railway',  cx: 312, cy: 396, s: 52, cw: 92, g: 'out',  icon: 'train',  name: 'Railway',  go: 'stats' },
    { id: 'push',     cx: 312, cy: 516, s: 52, cw: 92, g: 'out',  icon: 'bell',   name: 'Web Push', go: 'settings' }
  ];
  var EDGES = [
    { from: 'phone',    to: 'server' },
    { from: 'claude',   to: 'server' },
    { from: 'agents',   to: 'server' },
    { from: 'watch',    to: 'server' },
    { from: 'shortcut', to: 'server' },
    { from: 'server',   to: 'hubspace' },
    { from: 'server',   to: 'weather' },
    { from: 'server',   to: 'railway' },
    { from: 'server',   to: 'push' }
  ];
  var byId = {};
  NODES.forEach(function (n) { byId[n.id] = n; });

  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function svgEl(tag, attrs) {
    var n = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  }
  function icon(name) {
    var s = svgEl('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
    s.innerHTML = ICON[name];
    return s;
  }
  function goTab(name) { var t = document.querySelector('.tab[data-view="' + name + '"]') || document.querySelector('.tab[data-action="' + name + '"]'); if (t) t.click(); }

  function dur(sec) {
    if (sec == null) return '';
    var m = Math.floor(sec / 60), h = Math.floor(m / 60), d = Math.floor(h / 24);
    return d ? d + 'd ' + (h % 24) + 'h' : h ? h + 'h ' + (m % 60) + 'm' : Math.max(m, 1) + 'm';
  }
  function ago(t) {
    var m = Math.floor((Date.now() - t) / 60000);
    return m < 1 ? 'Just now' : m < 60 ? m + 'm ago' : Math.floor(m / 60) + 'h ago';
  }
  function money(n) { return '$' + (n < 10 ? n.toFixed(2) : n.toFixed(1)); }
  function live(dot) { return dot === 'ok' || dot === 'lag' || dot === 'hot'; }

  /* Turn the app's live state into a status dot and one short line per block. */
  function compute(s) {
    var r = {};
    function set(id, dot, sub) { r[id] = { dot: dot, sub: sub }; }
    if (!s) { NODES.forEach(function (n) { set(n.id, 'idle', 'No data'); }); return r; }
    var locked = !s.pin;
    set('phone', !s.online ? 'off' : locked ? 'idle' : 'ok', !s.online ? 'Offline' : locked ? 'No PIN yet' : 'Connected');
    var srv = s.server;
    set('server',
      s.ping === 'off' ? 'off' : srv && srv.errors > 0 ? 'hot' : (s.ping || 'idle'),
      s.ping === 'off' ? 'No answer' : srv ? (srv.errors > 0 ? srv.errors + (srv.errors === 1 ? ' error' : ' errors') : 'Up ' + dur(srv.uptimeSec)) : s.ping ? s.pingMs + ' ms' : 'Checking…');
    if (locked) {
      ['claude', 'agents', 'watch', 'shortcut', 'hubspace', 'weather', 'railway', 'push'].forEach(function (id) { set(id, 'idle', 'Locked'); });
      return r;
    }
    var u = s.usage, hot = Math.max(u.session, u.week) >= u.alertAt;
    set('claude', hot ? 'hot' : 'ok', u.session + '% · ' + u.week + '%');
    var a = s.agents;
    set('agents', a.waiting > 0 ? 'lag' : a.working > 0 ? 'ok' : 'idle', a.total ? (a.waiting ? a.waiting + ' waiting' : a.working + ' working') : 'None yet');
    set('watch', s.health && s.health.steps != null ? 'ok' : 'idle', s.health && s.health.steps != null ? s.health.steps.toLocaleString('en-US') + ' steps' : s.health ? 'No sync yet' : 'No data yet');
    set('shortcut', s.logTotal ? 'ok' : 'idle', s.logTotal ? s.logTotal + (s.logTotal === 1 ? ' entry' : ' entries') : 'None yet');
    var L = s.lights;
    set('hubspace', !L.total ? 'idle' : !L.reachable ? 'off' : L.reachable < L.total ? 'lag' : 'ok',
      !L.total ? 'No lights yet' : !L.reachable ? 'Unreachable' : L.reachable < L.total ? (L.total - L.reachable) + ' offline' : L.on + ' of ' + L.total + ' on');
    set('weather', s.weatherAt ? 'ok' : 'idle', s.weatherAt ? ago(s.weatherAt) : 'Not loaded');
    var rw = s.railway;
    set('railway', rw ? (rw.included && rw.used / rw.included * 100 >= u.alertAt ? 'hot' : 'ok') : 'idle', rw ? money(rw.used) + ' of $' + rw.included : 'No data yet');
    set('push', s.push ? 'ok' : 'idle', s.push ? 'Alerts on' : 'Alerts off');
    return r;
  }

  /* ---------- build the page ---------- */
  view.appendChild(el('h1', 'title', 'System'));
  view.appendChild(el('div', 'pj-sub', 'Live map. Tap a block to open it.'));

  var panel = el('div', 'sm-panel');
  var scroll = el('div', 'sm-scroll');
  scroll.setAttribute('role', 'group');
  scroll.setAttribute('aria-label', 'Map of how the dashboard connects');
  var world = el('div', 'sm-world');
  var canvas = el('div', 'sm-canvas');
  canvas.style.width = W + 'px';
  canvas.style.height = H + 'px';
  var svg = svgEl('svg', { width: W, height: H, viewBox: '0 0 ' + W + ' ' + H, 'aria-hidden': 'true', class: 'sm-cables' });
  canvas.appendChild(svg);
  [['Sources', 48], ['Server', 180], ['Services', 312]].forEach(function (c) {
    var t = el('div', 'sm-col', c[0]);
    t.style.left = (c[1] - 50) + 'px';
    canvas.appendChild(t);
  });
  world.appendChild(canvas);
  scroll.appendChild(world);
  panel.appendChild(scroll);
  view.appendChild(panel);

  var legend = el('div', 'sm-legend');
  [['ok', 'Live'], ['lag', 'Slow'], ['hot', 'Alert'], ['off', 'Down'], ['idle', 'Idle']].forEach(function (x) {
    var s = el('span');
    s.appendChild(el('i', 'sm-dot ' + x[0]));
    s.appendChild(document.createTextNode(x[1]));
    legend.appendChild(s);
  });
  view.appendChild(legend);
  var stamp = el('div', 'pj-sub sm-stamp');
  view.appendChild(stamp);

  // cables first (so blocks sit on top), then blocks
  EDGES.forEach(function (e) {
    var a = byId[e.from], b = byId[e.to];
    var x1 = a.cx + a.s / 2, y1 = a.cy, x2 = b.cx - b.s / 2, y2 = b.cy;
    var dx = Math.max(24, (x2 - x1) * 0.5);
    var d = 'M' + x1 + ' ' + y1 + ' C' + (x1 + dx) + ' ' + y1 + ' ' + (x2 - dx) + ' ' + y2 + ' ' + x2 + ' ' + y2;
    e.base = svgEl('path', { d: d, class: 'sm-cable idle' });
    e.flow = svgEl('path', { d: d, class: 'sm-flow none' });
    svg.appendChild(e.base);
    svg.appendChild(e.flow);
  });
  NODES.forEach(function (n) {
    var b = el('button', 'sm-node g-' + n.g);
    b.type = 'button';
    b.setAttribute('aria-label', n.name);
    b.style.left = (n.cx - n.cw / 2) + 'px';
    b.style.top = (n.cy - n.s / 2) + 'px';
    b.style.width = n.cw + 'px';
    var box = el('span', 'sm-box');
    box.style.width = n.s + 'px'; box.style.height = n.s + 'px';
    box.appendChild(el('span', 'sm-port l'));
    box.appendChild(el('span', 'sm-port r'));
    n.dotEl = el('i', 'sm-dot idle');
    box.appendChild(n.dotEl);
    var ic = el('span', 'sm-ic');
    ic.appendChild(icon(n.icon));
    box.appendChild(ic);
    b.appendChild(box);
    var cap = el('span', 'sm-cap');
    cap.appendChild(el('b', 'sm-nm', n.name));
    n.subEl = el('span', 'sm-sb', '');
    cap.appendChild(n.subEl);
    b.appendChild(cap);
    b.addEventListener('click', function () { goTab(n.go); });
    n.el = b;
    canvas.appendChild(b);
  });

  /* ---------- fit to the screen width ---------- */
  function fit() {
    var w = scroll.clientWidth || (window.innerWidth - 44);
    var s = Math.max(0.5, Math.min(1.5, w / W));
    world.style.width = Math.round(W * s) + 'px';
    world.style.height = Math.round(H * s) + 'px';
    canvas.style.transform = 'scale(' + s + ')';
  }

  /* ---------- live activity pulses ----------
     A bright dot travels along the cables when something really happens:
     a request from this app (phone > server > service, then back), or new data
     arriving from Claude, the watch, the Shortcut or the agents. */
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var pulsesNow = 0, lastTrip = {}, prevSnap = null;
  var C_OK = '#a8ee8c', C_BAD = '#ff3b30';
  function edgeBetween(a, b) {
    for (var i = 0; i < EDGES.length; i++) {
      var e = EDGES[i];
      if (e.from === a && e.to === b) return { e: e, rev: false };
      if (e.from === b && e.to === a) return { e: e, rev: true };
    }
    return null;
  }
  function flash(id) {
    var n = byId[id];
    if (!n || !n.el) return;
    n.el.classList.remove('hit');
    void n.el.offsetWidth;
    n.el.classList.add('hit');
    clearTimeout(n.hitT);
    n.hitT = setTimeout(function () { n.el.classList.remove('hit'); }, 700);
  }
  function runPulse(link, color, done) {
    var path = link.e.base, len = 0;
    try { len = path.getTotalLength(); } catch (x) {}
    if (!len) { done(); return; }
    var dots = [1, 0.55, 0.25].map(function (o, i) {
      var c = svgEl('circle', { r: 4.6 - i * 1.1, class: 'sm-pulse-dot', fill: color, opacity: o });
      c.style.filter = 'drop-shadow(0 0 6px ' + color + ')';
      svg.appendChild(c);
      return c;
    });
    var t0 = performance.now(), D = 600;
    function step(now) {
      var k = Math.min(1, (now - t0) / D);
      var ease = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      dots.forEach(function (c, i) {
        var q = Math.max(0, ease - i * 0.05);
        var pt = path.getPointAtLength((link.rev ? 1 - q : q) * len);
        c.setAttribute('cx', pt.x);
        c.setAttribute('cy', pt.y);
      });
      if (k < 1) requestAnimationFrame(step);
      else { dots.forEach(function (c) { if (c.parentNode) c.parentNode.removeChild(c); }); done(); }
    }
    requestAnimationFrame(step);
  }
  function trip(ids, color, back) {
    if (reduceMotion || document.hidden || !view.classList.contains('active') || pulsesNow >= 8) return;
    var seq = ids.slice();
    if (back) seq = seq.concat(ids.slice(0, -1).reverse());
    var hop = 0;
    pulsesNow++;
    function next() {
      if (hop >= seq.length - 1) { pulsesNow--; return; }
      var link = edgeBetween(seq[hop], seq[hop + 1]);
      var arrive = seq[hop + 1];
      hop++;
      if (!link) { next(); return; }
      runPulse(link, color, function () { flash(arrive); next(); });
    }
    next();
  }
  window.dashActivity = function (path, method, status) {
    if (!view.classList.contains('active')) return;
    var p = String(path || ''), ids = ['phone', 'server'];
    if (p.indexOf('/api/lights') === 0) ids.push('hubspace');
    else if (p.indexOf('/api/weather') === 0) ids.push('weather');
    else if (p.indexOf('/api/server') === 0) ids.push('railway');
    else if (p.indexOf('/api/push') === 0) ids.push('push');
    var key = ids.join('>') + method;
    var now = Date.now();
    if (lastTrip[key] && now - lastTrip[key] < 400) return; // a burst of the same request is one pulse
    lastTrip[key] = now;
    trip(ids, status >= 200 && status < 400 ? C_OK : C_BAD, true);
  };
  // data that arrives from outside: compare with the last look and pulse from the source into the server
  function watchChanges(s) {
    if (!s || !s.pin || !s.usage) { prevSnap = null; return; }
    var cur = {
      u: s.usage.session + ':' + s.usage.week,
      w: s.health ? s.health.steps : null,
      l: s.logTotal,
      a: s.agents.working + ':' + s.agents.waiting + ':' + s.agents.total
    };
    if (prevSnap) {
      if (cur.u !== prevSnap.u) trip(['claude', 'server'], C_OK);
      if (cur.w != null && cur.w !== prevSnap.w) trip(['watch', 'server'], C_OK);
      if (cur.l != null && cur.l !== prevSnap.l) trip(['shortcut', 'server'], C_OK);
      if (cur.a !== prevSnap.a) trip(['agents', 'server'], C_OK);
    }
    prevSnap = cur;
  }

  /* ---------- live status ---------- */
  function update() {
    var s = window.dashSnapshot ? window.dashSnapshot() : null;
    var st = compute(s);
    NODES.forEach(function (n) {
      var r = st[n.id];
      n.dot = r.dot;
      n.dotEl.className = 'sm-dot ' + r.dot;
      n.subEl.textContent = r.sub;
      n.el.classList.toggle('live', live(r.dot));
    });
    EDGES.forEach(function (e) {
      var a = byId[e.from], b = byId[e.to];
      var bad = a.dot === 'off' || b.dot === 'off';
      var ok = live(a.dot) && live(b.dot);
      var o = a.id === 'server' ? b : b.id === 'server' ? a : null;
      var kind = o ? (o.dot === 'hot' ? 'hot' : o.dot === 'lag' ? 'lag' : 'ok') : 'ok';
      e.base.setAttribute('class', 'sm-cable ' + (bad ? 'bad' : ok ? 'live' : 'idle'));
      e.flow.setAttribute('class', 'sm-flow ' + (ok ? 'f-' + kind : 'none'));
    });
    stamp.textContent = 'Updated ' + new Date().toLocaleTimeString('en-US', { timeZone: 'America/Tijuana', hour: 'numeric', minute: '2-digit', second: '2-digit' }) + ' Pacific';
    watchChanges(s);
  }

  function open() {
    fit();
    update();
    if (window.dashRefresh) window.dashRefresh();
  }
  var tab = document.querySelector('.tab[data-view="system"]');
  if (tab) tab.addEventListener('click', open);
  window.addEventListener('resize', fit);

  var tick = 0;
  setInterval(function () {
    if (!view.classList.contains('active') || document.hidden) return;
    update();
    if (++tick % 8 === 0 && window.dashRefresh) window.dashRefresh(); // about every 16 seconds
  }, 2000);

  fit();
  update();
})();
