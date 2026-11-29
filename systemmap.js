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


  /* ---------- landscape HUD ----------
     Turn the phone sideways on System and the page becomes a holographic heads-up display:
     the same live map, a streaming terminal feed, usage rings, a readout and an icon dock. */
  var HUD_ICON = {
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M18.4 5.6l-1.8 1.8M7.4 16.6l-1.8 1.8"/>',
    net: '<circle cx="6" cy="12" r="2.4"/><circle cx="18" cy="6" r="2.4"/><circle cx="18" cy="18" r="2.4"/><path d="M8.2 11l7.6-4M8.2 13l7.6 4"/>',
    list: '<path d="M5 6h14M5 12h14M5 18h9"/>'
  };
  var DOCK = [
    { go: 'home', icon: 'home', label: 'Home' },
    { go: 'projects', icon: 'agents', label: 'Projects' },
    { go: 'stats', icon: 'watch', label: 'Stats' },
    { go: 'lights', icon: 'bulb', label: 'Lights' },
    { go: 'weather', icon: 'cloud', label: 'Weather' },
    { go: 'system', icon: 'net', label: 'System', here: true },
    { go: 'settings', icon: 'gear', label: 'Settings' }
  ];
  // map geometry (viewBox 0 0 500 262): centers and box size
  var HG = {
    phone: [74, 28, 30], claude: [74, 82, 30], agents: [74, 136, 30], watch: [74, 190, 30], shortcut: [74, 244, 30],
    server: [250, 136, 46],
    hubspace: [426, 40, 30], weather: [426, 104, 30], railway: [426, 168, 30], push: [426, 232, 30]
  };

  function hudIcon(name, x, y, size) {
    var g = svgEl('svg', { x: x, y: y, width: size, height: size, viewBox: '0 0 24 24', class: 'hud-ic' });
    g.innerHTML = ICON[name] || HUD_ICON[name];
    return g;
  }

  var hud = el('div', 'hud');
  hud.hidden = true;
  hud.setAttribute('aria-label', 'System heads-up display');

  var top = el('div', 'hud-top');
  top.appendChild(el('div', 'hud-brand', 'SYSTEM'));
  var hTime = el('div', 'hud-time');
  top.appendChild(hTime);
  var hLive = el('div', 'hud-live');
  hLive.appendChild(el('i', 'sm-dot ok'));
  hLive.appendChild(el('span', null, 'LIVE'));
  top.appendChild(hLive);
  hud.appendChild(top);

  var main = el('div', 'hud-main');
  var mapPanel = el('div', 'hud-panel hud-map');
  mapPanel.appendChild(el('div', 'hud-ghost', 'ECOSYSTEM'));
  var hs = svgEl('svg', { viewBox: '0 0 500 272', preserveAspectRatio: 'xMidYMid meet', class: 'hud-svg' });
  EDGES.forEach(function (e) {
    var a = HG[e.from], b = HG[e.to];
    var x1 = a[0] + a[2] / 2, y1 = a[1], x2 = b[0] - b[2] / 2, y2 = b[1];
    var dx = (x2 - x1) * 0.5;
    var d = 'M' + x1 + ' ' + y1 + ' C' + (x1 + dx) + ' ' + y1 + ' ' + (x2 - dx) + ' ' + y2 + ' ' + x2 + ' ' + y2;
    e.hbase = svgEl('path', { d: d, class: 'sm-cable idle' });
    e.hflow = svgEl('path', { d: d, class: 'sm-flow none' });
    hs.appendChild(e.hbase);
    hs.appendChild(e.hflow);
  });
  NODES.forEach(function (n) {
    var g = HG[n.id], sz = g[2];
    var grp = svgEl('g', { class: 'hn g-' + n.g, tabindex: '0', role: 'button', 'aria-label': n.name });
    grp.appendChild(svgEl('rect', { x: g[0] - sz / 2, y: g[1] - sz / 2, width: sz, height: sz, rx: n.id === 'server' ? 14 : 9, class: 'hn-box' }));
    grp.appendChild(hudIcon(n.icon, g[0] - sz * 0.3, g[1] - sz * 0.3, sz * 0.6));
    n.hdot = svgEl('circle', { cx: g[0] + sz / 2 - 3, cy: g[1] - sz / 2 + 3, r: 3.6, class: 'hn-dot idle' });
    grp.appendChild(n.hdot);
    var side_ = n.g === 'in' ? 'end' : n.g === 'out' ? 'start' : 'middle';
    var tx = n.g === 'in' ? g[0] - sz / 2 - 9 : n.g === 'out' ? g[0] + sz / 2 + 9 : g[0];
    var ty = n.g === 'core' ? g[1] + sz / 2 + 15 : g[1] + 3.5;
    var t = svgEl('text', { x: tx, y: ty, 'text-anchor': side_, class: 'hn-nm' });
    t.textContent = n.name;
    grp.appendChild(t);
    grp.addEventListener('click', function () { goTab(n.go); });
    hs.appendChild(grp);
  });
  mapPanel.appendChild(hs);
  main.appendChild(mapPanel);

  var side = el('div', 'hud-side');
  var termPanel = el('div', 'hud-panel hud-term');
  termPanel.appendChild(el('div', 'hud-ghost', 'TERMINAL'));
  var log = el('div', 'hud-log');
  termPanel.appendChild(log);
  side.appendChild(termPanel);

  var row = el('div', 'hud-row');
  var gaugePanel = el('div', 'hud-panel hud-gauge');
  var gs = svgEl('svg', { viewBox: '0 0 100 100', class: 'hud-gsvg' });
  gs.appendChild(svgEl('circle', { cx: 50, cy: 50, r: 47, class: 'hg-ticks' }));
  gs.appendChild(svgEl('circle', { cx: 50, cy: 50, r: 38, class: 'hg-track' }));
  gs.appendChild(svgEl('circle', { cx: 50, cy: 50, r: 28, class: 'hg-track' }));
  var gWeek = svgEl('circle', { cx: 50, cy: 50, r: 38, class: 'hg-arc', pathLength: 100, 'stroke-dasharray': '0 100', transform: 'rotate(-90 50 50)' });
  var gSess = svgEl('circle', { cx: 50, cy: 50, r: 28, class: 'hg-arc', pathLength: 100, 'stroke-dasharray': '0 100', transform: 'rotate(-90 50 50)' });
  gs.appendChild(gWeek);
  gs.appendChild(gSess);
  var gTxt = svgEl('text', { x: 50, y: 54, 'text-anchor': 'middle', class: 'hg-txt' });
  gs.appendChild(gTxt);
  gaugePanel.appendChild(gs);
  row.appendChild(gaugePanel);

  var readPanel = el('div', 'hud-panel hud-read');
  var readVals = {};
  [['session', 'SESSION'], ['week', 'WEEK'], ['spend', 'RAILWAY'], ['steps', 'STEPS'], ['lights', 'LIGHTS'], ['agents', 'AGENTS']].forEach(function (r) {
    var k = el('span', 'hr-k', r[1]);
    var v = el('span', 'hr-v', '–');
    readVals[r[0]] = v;
    readPanel.appendChild(k);
    readPanel.appendChild(v);
  });
  row.appendChild(readPanel);
  side.appendChild(row);
  main.appendChild(side);
  hud.appendChild(main);

  var bottom = el('div', 'hud-bottom');
  var dock = el('div', 'hud-dock');
  DOCK.forEach(function (d) {
    var b = el('button', 'hud-d' + (d.here ? ' here' : ''));
    b.type = 'button';
    b.setAttribute('aria-label', d.label);
    var sv = svgEl('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' });
    sv.innerHTML = ICON[d.icon] || HUD_ICON[d.icon];
    b.appendChild(sv);
    if (!d.here) b.addEventListener('click', function () { goTab(d.go); });
    dock.appendChild(b);
  });
  bottom.appendChild(dock);
  var bar = el('div', 'hud-bar');
  bar.appendChild(el('div', 'hb-t', 'ECOSYSTEM'));
  var segs = el('div', 'hb-segs');
  var segEls = [];
  NODES.forEach(function () { var i = el('i'); segEls.push(i); segs.appendChild(i); });
  bar.appendChild(segs);
  var hbN = el('div', 'hb-n');
  bar.appendChild(hbN);
  bottom.appendChild(bar);
  hud.appendChild(bottom);
  document.body.appendChild(hud);

  var landscape = window.matchMedia('(orientation: landscape) and (max-height: 600px)');
  function hudOn() { return landscape.matches && view.classList.contains('active'); }
  function syncHud() {
    var on = hudOn();
    hud.hidden = !on;
    document.documentElement.classList.toggle('sm-hud-on', on);
    if (on) { update(); if (window.dashRefresh) window.dashRefresh(); }
  }
  if (landscape.addEventListener) landscape.addEventListener('change', syncHud); else landscape.addListener(syncHud);
  new MutationObserver(syncHud).observe(view, { attributes: true, attributeFilter: ['class'] });

  var feedAt = 0, lastDots = {};
  function pad(t, n) { t = String(t); while (t.length < n) t += ' '; return t; }
  function logLine(cls, text) {
    var d = el('div', 'hl ' + cls);
    d.textContent = text;
    log.appendChild(d);
    while (log.childNodes.length > 9) log.removeChild(log.firstChild);
  }
  function hudUpdate(s, st) {
    var now = new Date();
    hTime.textContent = now.toLocaleTimeString('en-US', { timeZone: 'America/Tijuana', hour: 'numeric', minute: '2-digit' });
    var liveN = 0;
    NODES.forEach(function (n, i) {
      n.hdot.setAttribute('class', 'hn-dot ' + n.dot);
      n.hdot.parentNode.setAttribute('class', 'hn g-' + n.g + (live(n.dot) ? ' live' : ''));
      if (live(n.dot)) liveN++;
      segEls[i].className = live(n.dot) ? 'on ' + n.dot : (n.dot === 'off' ? 'off' : '');
    });
    hbN.textContent = liveN + ' / ' + NODES.length + ' LIVE';
    hLive.firstChild.className = 'sm-dot ' + (byId.server.dot === 'off' ? 'off' : byId.server.dot === 'idle' ? 'idle' : 'ok');
    EDGES.forEach(function (e) {
      e.hbase.setAttribute('class', e.base.getAttribute('class'));
      e.hflow.setAttribute('class', e.flow.getAttribute('class'));
    });
    // terminal: report changes right away, otherwise walk the blocks one line per tick
    var changed = false;
    NODES.forEach(function (n) {
      if (lastDots[n.id] && lastDots[n.id] !== n.dot) { logLine('d-' + n.dot, '! ' + pad(n.name.toLowerCase(), 9) + lastDots[n.id] + ' > ' + n.dot); changed = true; }
      lastDots[n.id] = n.dot;
    });
    if (!changed) {
      var n = NODES[feedAt++ % NODES.length];
      logLine('d-' + n.dot, '> ' + pad(n.name.toLowerCase(), 9) + n.sub);
    }
    // rings + readout
    if (s && s.usage) {
      var u = s.usage;
      gWeek.setAttribute('stroke-dasharray', Math.min(100, u.week) + ' 100');
      gSess.setAttribute('stroke-dasharray', Math.min(100, u.session) + ' 100');
      gWeek.classList.toggle('hot', u.week >= u.alertAt);
      gSess.classList.toggle('hot', u.session >= u.alertAt);
      gTxt.textContent = u.session + '%';
      readVals.session.textContent = u.session + '%';
      readVals.week.textContent = u.week + '%';
    } else { gTxt.textContent = '–'; }
    readVals.spend.textContent = s && s.railway ? money(s.railway.used) + ' / $' + s.railway.included : '–';
    readVals.steps.textContent = s && s.health && s.health.steps != null ? s.health.steps.toLocaleString('en-US') : '–';
    readVals.lights.textContent = s && s.lights && s.lights.total ? s.lights.on + ' / ' + s.lights.total : '–';
    readVals.agents.textContent = s && s.agents ? s.agents.working + ' / ' + s.agents.total : '–';
  }

  /* ---------- live status ---------- */
  function update() {
    var s = window.dashSnapshot ? window.dashSnapshot() : null;
    var st = compute(s);
    NODES.forEach(function (n) {
      var r = st[n.id];
      n.dot = r.dot;
      n.sub = r.sub;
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
    if (hudOn()) hudUpdate(s, st);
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
