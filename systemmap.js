'use strict';
/* System page: an n8n-style map of how the dashboard connects, with live status.
   Blocks are nodes, cables carry little moving dots when both ends are live. Tap a block to open its page.
   Live data comes from app.js through window.dashSnapshot(). */
(function () {
  var view = document.getElementById('view-system');
  if (!view) return;

  var W = 1218, H = 660;
  var ZOOMS = [['Fit', 0], ['60%', 0.6], ['100%', 1]];
  var ZOOM_KEY = 'claude-usage-map-zoom';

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
    bell: '<path d="M6 9a6 6 0 0 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9z"/><path d="M10 19a2 2 0 0 0 4 0"/>',
    map: '<circle cx="5" cy="12" r="2.2"/><circle cx="19" cy="6" r="2.2"/><circle cx="19" cy="18" r="2.2"/><path d="M7.2 12h3.3c2 0 2.500-6 6.300-6M10.500 12c2 0 2.500 6 6.300 6"/>'
  };

  /* Blocks. g = which column group (colors the icon), go = the tab it opens. */
  var NODES = [
    { id: 'phone',    x: 24,  y: 40,  w: 200, h: 84,  g: 'in',   icon: 'phone',  name: 'This app',    go: 'home' },
    { id: 'claude',   x: 24,  y: 160, w: 200, h: 84,  g: 'in',   icon: 'claude', name: 'Claude',      go: 'stats' },
    { id: 'agents',   x: 24,  y: 280, w: 200, h: 84,  g: 'in',   icon: 'agents', name: 'Agents',      go: 'projects' },
    { id: 'watch',    x: 24,  y: 400, w: 200, h: 84,  g: 'in',   icon: 'watch',  name: 'Watch',       go: 'stats' },
    { id: 'shortcut', x: 24,  y: 520, w: 200, h: 84,  g: 'in',   icon: 'bolt',   name: 'Shortcut',    go: 'stats' },
    { id: 'server',   x: 344, y: 238, w: 224, h: 112, g: 'core', icon: 'server', name: 'Server',      go: 'stats', big: true },
    { id: 'hubspace', x: 684, y: 80,  w: 200, h: 84,  g: 'out',  icon: 'home',   name: 'Hubspace',    go: 'lights' },
    { id: 'weather',  x: 684, y: 200, w: 200, h: 84,  g: 'out',  icon: 'cloud',  name: 'Weather',     go: 'weather' },
    { id: 'railway',  x: 684, y: 320, w: 200, h: 84,  g: 'out',  icon: 'train',  name: 'Railway',     go: 'stats' },
    { id: 'push',     x: 684, y: 440, w: 200, h: 84,  g: 'out',  icon: 'bell',   name: 'Web Push',    go: 'settings' },
    { id: 'lights',   x: 994, y: 80,  w: 200, h: 84,  g: 'out',  icon: 'bulb',   name: 'Lights',      go: 'lights' },
    { id: 'alerts',   x: 994, y: 440, w: 200, h: 84,  g: 'in',   icon: 'phone',  name: 'Phone',       go: 'settings' }
  ];
  var EDGES = [
    { from: 'phone',    to: 'server',   label: 'HTTPS' },
    { from: 'claude',   to: 'server',   label: 'MCP' },
    { from: 'agents',   to: 'server',   label: 'reports' },
    { from: 'watch',    to: 'server',   label: 'sync' },
    { from: 'shortcut', to: 'server',   label: 'log' },
    { from: 'server',   to: 'hubspace', label: 'API' },
    { from: 'server',   to: 'weather',  label: 'forecast' },
    { from: 'server',   to: 'railway',  label: 'usage' },
    { from: 'server',   to: 'push',     label: 'alerts' },
    { from: 'hubspace', to: 'lights',   label: 'cloud' },
    { from: 'push',     to: 'alerts',   label: 'notify' }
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
    return m < 1 ? 'just now' : m < 60 ? m + 'm ago' : Math.floor(m / 60) + 'h ago';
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
      ['claude', 'agents', 'watch', 'shortcut', 'hubspace', 'weather', 'railway', 'push', 'lights', 'alerts'].forEach(function (id) { set(id, 'idle', 'Locked'); });
      return r;
    }
    var u = s.usage, hot = Math.max(u.session, u.week) >= u.alertAt;
    set('claude', hot ? 'hot' : 'ok', u.session + '% · week ' + u.week + '%');
    var a = s.agents;
    set('agents', a.waiting > 0 ? 'lag' : a.working > 0 ? 'ok' : 'idle', a.total ? a.working + ' working' + (a.waiting ? ' · ' + a.waiting + ' waiting' : '') : 'None yet');
    set('watch', s.health && s.health.steps != null ? 'ok' : 'idle', s.health && s.health.steps != null ? s.health.steps.toLocaleString('en-US') + ' steps' : s.health ? 'Waiting for sync' : 'No data yet');
    set('shortcut', s.logTotal ? 'ok' : 'idle', s.logTotal ? s.logTotal + (s.logTotal === 1 ? ' entry' : ' entries') : 'None yet');
    var L = s.lights;
    set('hubspace', !L.total ? 'idle' : L.reachable ? 'ok' : 'off', !L.total ? 'No lights yet' : L.reachable ? 'Signed in' : 'Unreachable');
    set('lights', !L.total ? 'idle' : L.reachable < L.total ? 'lag' : 'ok', !L.total ? 'None found' : L.on + ' of ' + L.total + ' on' + (L.reachable < L.total ? ' · ' + (L.total - L.reachable) + ' offline' : ''));
    set('weather', s.weatherAt ? 'ok' : 'idle', s.weatherAt ? 'Updated ' + ago(s.weatherAt) : 'Not loaded');
    var rw = s.railway;
    set('railway', rw ? (rw.included && rw.used / rw.included * 100 >= u.alertAt ? 'hot' : 'ok') : 'idle', rw ? money(rw.used) + ' of $' + rw.included : 'No data yet');
    set('push', s.push ? 'ok' : 'idle', s.push ? 'Phone subscribed' : 'Not turned on');
    set('alerts', s.push ? 'ok' : 'idle', s.push ? 'Alerts on' : 'Alerts off');
    return r;
  }

  /* ---------- build the page ---------- */
  var zoom = 0.6;
  try { var z = parseFloat(localStorage.getItem(ZOOM_KEY)); if (z === 0 || z === 0.6 || z === 1) zoom = z; } catch (e) {}

  view.appendChild(el('h1', 'title', 'System'));
  view.appendChild(el('div', 'pj-sub', 'Live map. Tap a block to open it.'));
  var top = el('div', 'sm-top');
  var zoomBox = el('div', 'wx-units');
  top.appendChild(zoomBox);
  view.appendChild(top);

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

  // cables first (so blocks sit on top), then ports, blocks and labels
  EDGES.forEach(function (e) {
    var a = byId[e.from], b = byId[e.to];
    var x1 = a.x + a.w, y1 = a.y + a.h / 2, x2 = b.x, y2 = b.y + b.h / 2;
    var dx = Math.max(70, Math.abs(x2 - x1) * 0.5);
    var d = 'M' + x1 + ' ' + y1 + ' C' + (x1 + dx) + ' ' + y1 + ' ' + (x2 - dx) + ' ' + y2 + ' ' + x2 + ' ' + y2;
    e.base = svgEl('path', { d: d, class: 'sm-cable idle' });
    e.flow = svgEl('path', { d: d, class: 'sm-flow none' });
    svg.appendChild(e.base);
    svg.appendChild(e.flow);
    var lab = el('span', 'sm-label', e.label);
    lab.style.left = ((x1 + 3 * (x1 + dx) + 3 * (x2 - dx) + x2) / 8) + 'px';
    lab.style.top = ((y1 + y2) / 2) + 'px';
    canvas.appendChild(lab);
  });
  NODES.forEach(function (n) {
    var b = el('button', 'sm-node g-' + n.g + (n.big ? ' big' : ''));
    b.type = 'button';
    b.style.left = n.x + 'px'; b.style.top = n.y + 'px'; b.style.width = n.w + 'px'; b.style.height = n.h + 'px';
    b.appendChild(el('span', 'sm-port l'));
    b.appendChild(el('span', 'sm-port r'));
    n.dotEl = el('i', 'sm-dot idle');
    b.appendChild(n.dotEl);
    var ic = el('span', 'sm-ic');
    ic.appendChild(icon(n.icon));
    b.appendChild(ic);
    var tx = el('span', 'sm-tx');
    tx.appendChild(el('b', 'sm-nm', n.name));
    n.subEl = el('span', 'sm-sb', '');
    tx.appendChild(n.subEl);
    b.appendChild(tx);
    b.addEventListener('click', function () { goTab(n.go); });
    n.el = b;
    canvas.appendChild(b);
  });

  /* ---------- zoom ---------- */
  function setZoom(z) {
    zoom = z;
    try { localStorage.setItem(ZOOM_KEY, String(z)); } catch (e) {}
    var s = z || Math.min(1, Math.max(0.2, (scroll.clientWidth || 346) / W));
    world.style.width = Math.round(W * s) + 'px';
    world.style.height = Math.round(H * s) + 'px';
    canvas.style.transform = 'scale(' + s + ')';
    scroll.style.height = Math.round(Math.min(Math.max(H * s, 180), 560)) + 'px';
    Array.prototype.forEach.call(zoomBox.children, function (c, i) { c.classList.toggle('on', ZOOMS[i][1] === z); });
  }
  ZOOMS.forEach(function (zv) {
    var c = el('button', 'wx-chip', zv[0]);
    c.type = 'button';
    c.addEventListener('click', function () { setZoom(zv[1]); });
    zoomBox.appendChild(c);
  });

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
      var kind = a.dot === 'hot' || b.dot === 'hot' ? 'hot' : a.dot === 'lag' || b.dot === 'lag' ? 'lag' : 'ok';
      e.base.setAttribute('class', 'sm-cable ' + (bad ? 'bad' : ok ? 'live' : 'idle'));
      e.flow.setAttribute('class', 'sm-flow ' + (ok ? 'f-' + kind : 'none'));
    });
    stamp.textContent = 'Updated ' + new Date().toLocaleTimeString('en-US', { timeZone: 'America/Tijuana', hour: 'numeric', minute: '2-digit', second: '2-digit' }) + ' Pacific';
  }

  function open() {
    setZoom(zoom);
    update();
    if (window.dashRefresh) window.dashRefresh();
  }
  var tab = document.querySelector('.tab[data-view="system"]');
  if (tab) tab.addEventListener('click', open);

  var tick = 0;
  setInterval(function () {
    if (!view.classList.contains('active') || document.hidden) return;
    update();
    if (++tick % 8 === 0 && window.dashRefresh) window.dashRefresh(); // about every 16 seconds
  }, 2000);

  setZoom(zoom);
  update();
})();
