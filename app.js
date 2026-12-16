(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var KEY = 'claude-usage-v1';
  var ALERT_AT = 80; // bell dot shows when any limit reaches this %

  /* ---------- welcome screen: split-flap board ---------- */
  var BOOT_KEY = 'claude-usage-boot'; // '0' = boot screen off. On by default.
  function bootOn() { try { return localStorage.getItem(BOOT_KEY) !== '0'; } catch (e) { return true; } }
  var WELCOME_KEY = 'claude-usage-welcome'; // '1' = on. Off by default.
  function welcomeOn() { try { return localStorage.getItem(WELCOME_KEY) === '1'; } catch (e) { return false; } }
  function startWelcome() { // runs once per app launch, right after a successful login (only if switched on in Settings)
    var root = $('welcome'), board = $('wlBoard');
    if (!root || !board || !welcomeOn() || window.dashBooting) return; // the boot screen goes first
    var COLS = 11; // odd, so 7, 9 and 5 tiles all sit exactly in the middle
    var SLOW = 1.2; // timing multiplier
    var ROWS = ['', 'WELCOME', 'TO JARVIS', ''];
    var TILE = { G: '#b6eb67', B: '#6189f5', V: '#c24fd0', O: '#ff8a5c', Y: '#ffc94d' };
    var ACCENT = ['#00ff41', '#00cc33', '#009926', '#2bff6b', '#7dff9b'];
    var KANA = '\uff71\uff72\uff73\uff74\uff75\uff76\uff77\uff78\uff79\uff7a\uff7b\uff7c\uff7d\uff7e\uff7f\uff80\uff81\uff82\uff83\uff84\uff85\uff86\uff87\uff88\uff89\uff8a\uff8b\uff8c\uff8d\uff8e\uff8f\uff90\uff91\uff92\uff93\uff94\uff95\uff96\uff97\uff98\uff99\uff9a\uff9b\uff9c\uff9d';
    var SET = KANA + '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    var done = false;
    try { if (sessionStorage.getItem('claude-usage-welcomed')) return; sessionStorage.setItem('claude-usage-welcomed', '1'); } catch (e) {}
    root.hidden = false;

    function target(row) { // one board row as COLS faces, centered
      var faces = [], i, t = ROWS[row];
      var m, re = /\{([GBVOY])\}|(.)/g;
      while ((m = re.exec(t)) !== null) faces.push(m[1] ? 'T:' + TILE[m[1]] : m[2]);
      var out = [], start = Math.floor((COLS - faces.length) / 2);
      for (i = 0; i < COLS; i++) out.push(i >= start && i < start + faces.length ? faces[i - start] : ' ');
      return out;
    }
    function half(cls) { var h = document.createElement('div'); h.className = 'fh ' + cls; h.appendChild(document.createElement('span')); return h; }
    function face(h, v, color) {
      var tile = v.indexOf('T:') === 0;
      h.style.background = tile ? v.slice(2) : '';
      h.firstChild.textContent = tile ? '' : v;
      h.firstChild.style.color = color || '';
    }
    function makeCell() {
      var c = document.createElement('div'); c.className = 'fc';
      c.t = half('t'); c.b = half('b'); c.ft = half('t fl'); c.fb = half('b fl');
      [c.t, c.b, c.ft, c.fb].forEach(function (h) { c.appendChild(h); });
      c.cur = ' ';
      return c;
    }
    function flip(c, next, ms, last, color) {
      return new Promise(function (resolve) {
        face(c.ft, c.cur, c.curColor); face(c.fb, next, color);
        face(c.t, next, color);
        c.ft.style.visibility = c.fb.style.visibility = 'visible';
        c.ft.animate([{ transform: 'rotateX(0deg)' }, { transform: 'rotateX(-90deg)' }], { duration: ms / 2, easing: 'ease-in', fill: 'forwards' });
        var a = c.fb.animate([{ transform: 'rotateX(90deg)' }, { transform: 'rotateX(0deg)' }], { duration: ms / 2, delay: ms / 2, easing: last ? 'cubic-bezier(.3,1.5,.6,1)' : 'ease-out', fill: 'both' });
        a.onfinish = function () {
          face(c.b, next, color); c.cur = next; c.curColor = color;
          c.ft.style.visibility = c.fb.style.visibility = 'hidden';
          c.ft.getAnimations().concat(c.fb.getAnimations()).forEach(function (x) { x.cancel(); });
          resolve();
        };
      });
    }
    var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
    var rnd = function (a, b) { return a + Math.floor(Math.random() * (b - a + 1)); };

    async function run(c, goal, delay) {
      await sleep(delay);
      var steps = goal === ' ' ? rnd(3, 6) : rnd(12, 20);
      for (var i = 1; i <= steps && !done; i++) {
        var last = i === steps;
        var ch = last ? goal : SET.charAt(rnd(0, SET.length - 1));
        var color = last ? '' : ACCENT[rnd(0, ACCENT.length - 1)];
        await flip(c, ch, (last ? 320 : 80) * SLOW, last, color);
        if (!last) await sleep(0);
      }
    }

    function finish() {
      if (done) return;
      done = true;
      root.classList.add('out');
      setTimeout(function () { root.remove(); }, 600);
    }
    root.addEventListener('click', finish);

    var cells = [], jobs = [];
    ROWS.forEach(function (_, r) {
      var goals = target(r);
      goals.forEach(function (g, col) {
        var c = makeCell(); board.appendChild(c); cells.push(c);
        face(c.t, ' '); face(c.b, ' ');
        jobs.push([c, g, (col * 40 + r * 60) * SLOW]);
      });
    });
    var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      jobs.forEach(function (j) { face(j[0].t, j[1]); face(j[0].b, j[1]); });
      setTimeout(finish, 1400 * SLOW);
    } else {
      Promise.all(jobs.map(function (j) { return run(j[0], j[1], j[2]); })).then(function () { setTimeout(finish, 1300 * SLOW); });
    }
  }

  /* ---------- no pinch zoom (Safari ignores user-scalable=no, so block the gesture itself) ---------- */
  ['gesturestart', 'gesturechange', 'gestureend'].forEach(function (n) { document.addEventListener(n, function (e) { e.preventDefault(); }, { passive: false }); });
  document.addEventListener('touchmove', function (e) { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });

  /* ---------- state ---------- */
  function seed() {
    var now = Date.now();
    return { sessionPct: 45, weeklyPct: 62, sessionResetAt: now + (2 * 60 + 10) * 60000, weeklyResetAt: now + 3 * 86400000 };
  }
  function load() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY));
      if (s && typeof s.sessionPct === 'number' && typeof s.weeklyPct === 'number' &&
          typeof s.sessionResetAt === 'number' && typeof s.weeklyResetAt === 'number') return s;
    } catch (e) {}
    var d = seed();
    persist(d);
    return d;
  }
  function persist(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) {} }
  var state = load();
  function pushUsage() {
    if (!getPin()) return;
    api('/api/usage', { method: 'POST', body: { sessionPct: state.sessionPct, weeklyPct: state.weeklyPct, sessionResetAt: state.sessionResetAt, weeklyResetAt: state.weeklyResetAt } });
  }
  // The server copy wins when it is newer (for example Claude saved a fresh reading from a screenshot).
  async function pullUsage() {
    if (!getPin()) return;
    var r = await api('/api/usage');
    var u = r.status === 200 && r.data && r.data.usage;
    if (!u || !(u.updatedAt > (state.updatedAt || 0))) return;
    state.sessionPct = u.sessionPct; state.weeklyPct = u.weeklyPct;
    state.sessionResetAt = u.sessionResetAt; state.weeklyResetAt = u.weeklyResetAt;
    state.updatedAt = u.updatedAt;
    persist(state);
    gaugesLive = true;
    render();
    if ($('view-stats').classList.contains('active') && lastServer) renderStats(lastServer);
  }

  // After a reset time passes, that limit's usage counts as 0 until new numbers are entered.
  function effective(pct, resetAt) {
    var left = resetAt - Date.now();
    return left > 0 ? { pct: pct, left: left } : { pct: 0, left: 0 };
  }

  /* ---------- formatting ---------- */
  function parts(ms) {
    var m = Math.max(0, Math.ceil(ms / 60000));
    var d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), r = m % 60;
    if (d > 0) return h > 0 ? [[d, 'd'], [h, 'h']] : [[d, 'd']];
    if (h > 0) return [[h, 'h'], [r, 'm']];
    return [[r, 'm']];
  }
  function partsHTML(p) { return p.map(function (x) { return x[0] + '<span class="u">' + x[1] + '</span>'; }).join(' '); }
  function partsText(p) { return p.map(function (x) { return x[0] + x[1]; }).join(' '); }
  function pctHTML(n) { return Math.round(n) + '<span class="u">%</span>'; }

  /* ---------- render ---------- */
  var gaugesLive = false;
  function setGauge(fill, label, pct) {
    var track = fill.parentNode;
    var px = track.clientHeight * pct / 100;
    label.textContent = Math.round(pct) + '%';
    fill.classList.toggle('short', px < 124); // too short to fit label above the knob
    fill.style.height = pct + '%';
  }

  var lastUsageSig = '';
  function render() {
    var s = effective(state.sessionPct, state.sessionResetAt);
    var w = effective(state.weeklyPct, state.weeklyResetAt);

    $('bigNum').textContent = Math.round(s.pct);
    $('pillWeekly').innerHTML = pctHTML(w.pct);
    $('pillSessReset').innerHTML = s.left > 0 ? partsHTML(parts(s.left)) : 'Reset';
    $('pillWeekReset').innerHTML = w.left > 0 ? partsHTML(parts(w.left)) : 'Reset';

    $('cardSessVal').innerHTML = Math.round(s.pct) + '<span class="u">% used</span>';
    $('cardWeekVal').innerHTML = Math.round(w.pct) + '<span class="u">% used</span>';
    $('cardSessSub').textContent = s.left > 0 ? 'Resets in ' + partsText(parts(s.left)) : 'Reset. Enter new numbers.';
    $('cardWeekSub').textContent = w.left > 0 ? 'Resets in ' + partsText(parts(w.left)) : 'Reset. Enter new numbers.';

    $('badge').hidden = Math.max(s.pct, w.pct) < ALERT_AT;
    // Keep the Claude chip on Home current, but only rebuild Home when the numbers actually change
    var sig = Math.round(s.pct) + '|' + Math.round(w.pct);
    if (sig !== lastUsageSig) { lastUsageSig = sig; if (quickTiles && lights && lights.length && hiddenW) renderQuick(); }

    if (gaugesLive) {
      setGauge($('fillSess'), $('lblSess'), s.pct);
      setGauge($('fillWeek'), $('lblWeek'), w.pct);
    }
  }

  // Gauges rise from 0 on load
  render();
  requestAnimationFrame(function () {
    requestAnimationFrame(function () { gaugesLive = true; render(); });
  });
  setInterval(render, 20000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) render(); });

  /* ---------- tabs ---------- */
  var tabs = Array.prototype.slice.call(document.querySelectorAll('.tab'));
  var ind = $('ind');
  function placeInd(animate) {
    var active = document.querySelector('.tab.tmp-on') || document.querySelector('.tab.active');
    if (!active) return;
    ind.classList.toggle('no-anim', !animate);
    ind.style.transform = 'translate(' + active.offsetLeft + 'px,' + active.offsetTop + 'px)';
  }
  placeInd(false);
  requestAnimationFrame(function () { placeInd(false); });
  window.addEventListener('resize', function () { placeInd(false); render(); fitMain(); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { placeInd(false); fitMain(); });

  tabs.forEach(function (t) {
    t.addEventListener('click', function () {
      var setOpen = document.documentElement.classList.contains('set-open');
      if (t.getAttribute('data-action') === 'settings') { if (setOpen) closeSettings(); else openSettings(); return; }
      if (setOpen) closeSettings();
      var name = t.getAttribute('data-view');
      tabs.forEach(function (o) {
        var on = o === t;
        o.classList.toggle('active', on);
        if (on) o.setAttribute('aria-current', 'page'); else o.removeAttribute('aria-current');
      });
      document.querySelectorAll('.view').forEach(function (v) { v.classList.toggle('active', v.id === 'view-' + name); });
      document.documentElement.classList.toggle('lights-active', name === 'lights');
      placeInd(true);
      var scr = $('tabScroll'), pg = t.parentNode.offsetLeft; // show the page this tab is on
      if (Math.abs(scr.scrollLeft - pg) > 4) scr.scrollTo({ left: pg, behavior: 'smooth' });
      window.scrollTo(0, 0);
      if (name === 'home') { render(); refreshQuick(); }
      if (name === 'stats') { renderStats(lastServer || (getPin() ? undefined : null)); loadServer(); if (statsMode === 'trends') loadTrends(); }
      if (name === 'lights') loadLights({ silent: lights.length > 0 });
      if (name === 'projects') { agRender(); loadAgents(); }
    });
  });

  /* ---------- toast + bell ---------- */
  var toastTimer;
  var standalone = !!(navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches));
  var islTimers = [];
  function island(title, sub, color) {
    var el = $('island');
    islTimers.forEach(clearTimeout); islTimers = [];
    $('islT').textContent = title;
    $('islS').textContent = sub || '';
    $('islDot').style.background = color || '#34c759';
    el.classList.remove('open', 'show');
    el.classList.add('measure');
    var h = Math.min(Math.max(78, el.offsetHeight), 240);
    el.classList.remove('measure');
    el.style.setProperty('--ih', h + 'px');
    el.classList.add('show');
    void el.offsetWidth;
    el.classList.add('open');
    islTimers.push(setTimeout(function () { el.classList.remove('open'); }, 2600));
    islTimers.push(setTimeout(function () { el.classList.remove('show'); }, 3200));
  }
  function lightColor(l) {
    if (!l || !l.on) return '#8e8e93';
    var c = l.mode === 'color' && l.color ? l.color : (l.canTemp ? kelvinToRgb(l.temp || 3000) : { r: 52, g: 199, b: 89 });
    return 'rgb(' + c.r + ',' + c.g + ',' + c.b + ')';
  }
  function toast(msg, color) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }
  $('bell').addEventListener('click', function () {
    var s = effective(state.sessionPct, state.sessionResetAt);
    var w = effective(state.weeklyPct, state.weeklyResetAt);
    var high = Math.max(s.pct, w.pct) >= ALERT_AT;
    var line = 'Session ' + Math.round(s.pct) + '% · Weekly ' + Math.round(w.pct) + '%';
    // The Dynamic Island animation is only used here, when you tap the bell
    if (standalone) island(high ? 'Close to a limit' : 'Claude usage', line, high ? '#ff9f0a' : '#34c759');
    else toast((high ? 'Close to a limit. ' : '') + line);
  });

  /* ---------- add-usage sheet ---------- */
  var sheet = $('sheet'), scrim = $('scrim');
  var ids = ['inSessPct', 'inSessH', 'inSessM', 'inWeekPct', 'inWeekD', 'inWeekH'];
  var orig = {};

  function openSheet() {
    var s = effective(state.sessionPct, state.sessionResetAt);
    var w = effective(state.weeklyPct, state.weeklyResetAt);
    var sm = Math.max(0, Math.ceil(s.left / 60000));
    var wm = Math.max(0, Math.ceil(w.left / 60000));
    var v = {
      inSessPct: Math.round(s.pct),
      inSessH: Math.floor(sm / 60),
      inSessM: sm % 60,
      inWeekPct: Math.round(w.pct),
      inWeekD: Math.floor(wm / 1440),
      inWeekH: Math.floor((wm % 1440) / 60)
    };
    ids.forEach(function (id) { $(id).value = String(v[id]); orig[id] = String(v[id]); });
    scrim.classList.add('open');
    sheet.classList.add('open');
    setTimeout(function () { $('inSessPct').focus(); }, 320);
  }
  function closeSheet() {
    scrim.classList.remove('open');
    sheet.classList.remove('open');
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  }
  function num(id, max) {
    var n = parseInt($(id).value, 10);
    if (!isFinite(n) || n < 0) n = 0;
    return Math.min(n, max);
  }
  function changed(a) { return a.some(function (id) { return $(id).value.trim() !== orig[id]; }); }

  $('addBtn').addEventListener('click', openSheet);
  $('cancelBtn').addEventListener('click', closeSheet);
  function dismiss() {
    if (promptResolve) finishPrompt(null);
    else if ($('widgetSheet').classList.contains('open')) closeWidgets();
    else if ($('carSheet').classList.contains('open')) closeCars();
    else if ($('settingsSheet').classList.contains('open')) closeSettings();
    else closeSheet();
  }
  scrim.addEventListener('click', dismiss);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') dismiss(); });

  sheet.addEventListener('submit', function (e) {
    e.preventDefault();
    var now = Date.now();
    state.sessionPct = Math.min(100, num('inSessPct', 100));
    state.weeklyPct = Math.min(100, num('inWeekPct', 100));
    // Only move a reset time when its fields were edited, so untouched minutes don't drift.
    if (changed(['inSessH', 'inSessM'])) {
      state.sessionResetAt = now + (num('inSessH', 999) * 60 + num('inSessM', 59)) * 60000;
    }
    if (changed(['inWeekD', 'inWeekH'])) {
      state.weeklyResetAt = now + (num('inWeekD', 99) * 24 + num('inWeekH', 23)) * 3600000;
    }
    state.updatedAt = now;
    persist(state);
    pushUsage();
    closeSheet();
    gaugesLive = true;
    render();
    toast('Saved');
  });

  /* ---------- prompt sheet (PIN and email code) ---------- */
  var promptSheet = $('promptSheet');
  var promptResolve = null;

  function askInput(o) {
    return new Promise(function (resolve) {
      var inp = $('promptInput');
      $('promptTitle').textContent = o.title;
      $('promptHint').textContent = o.hint || '';
      $('promptLabel').textContent = o.label;
      $('promptOk').textContent = o.ok || 'Continue';
      inp.type = o.type || 'text';
      inp.setAttribute('inputmode', o.inputmode || 'text');
      inp.value = o.value || '';
      inp.maxLength = o.max || 60;
      promptResolve = resolve;
      scrim.classList.add('open');
      promptSheet.classList.add('open');
      setTimeout(function () { inp.focus(); }, 320);
    });
  }
  function finishPrompt(val) {
    var r = promptResolve;
    promptResolve = null;
    scrim.classList.remove('open');
    promptSheet.classList.remove('open');
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    if (r) r(val);
  }
  promptSheet.addEventListener('submit', function (e) {
    e.preventDefault();
    var v = $('promptInput').value.trim();
    if (v) finishPrompt(v);
  });
  $('promptCancel').addEventListener('click', function () { finishPrompt(null); });

  /* ---------- color helpers ---------- */
  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
  function kelvinToRgb(k) { // Tanner Helland approximation
    var t = clamp(k, 1000, 40000) / 100, r, g, b;
    r = t <= 66 ? 255 : clamp(329.698727446 * Math.pow(t - 60, -0.1332047592), 0, 255);
    g = t <= 66 ? clamp(99.4708025861 * Math.log(t) - 161.1195681661, 0, 255) : clamp(288.1221695283 * Math.pow(t - 60, -0.0755148492), 0, 255);
    b = t >= 66 ? 255 : (t <= 19 ? 0 : clamp(138.5177312231 * Math.log(t - 10) - 305.0447927307, 0, 255));
    return { r: Math.round(r), g: Math.round(g), b: Math.round(b) };
  }
  function hsvToRgb(h, s, v) {
    s /= 100; v /= 100;
    var c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c, r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; } else if (h < 120) { r = x; g = c; } else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; } else if (h < 300) { r = x; b = c; } else { r = c; b = x; }
    return { r: Math.round((r + m) * 255), g: Math.round((g + m) * 255), b: Math.round((b + m) * 255) };
  }
  function rgbToHsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, h = 0;
    if (d) {
      if (mx === r) h = 60 * (((g - b) / d) % 6);
      else if (mx === g) h = 60 * ((b - r) / d + 2);
      else h = 60 * ((r - g) / d + 4);
    }
    return { h: Math.round((h + 360) % 360), s: Math.round(mx ? d / mx * 100 : 0) };
  }
  function hex(c) { return '#' + [c.r, c.g, c.b].map(function (n) { return ('0' + n.toString(16)).slice(-2); }).join('').toUpperCase(); }
  function css(c) { return 'rgb(' + c.r + ',' + c.g + ',' + c.b + ')'; }

  /* ---------- Hubspace lights ---------- */
  /* ---------- Face ID: state ---------- */
  var FACE_KEY = 'claude-usage-faceid';
  var memPin = ''; // with Face ID on, the session token lives only in memory, never on disk
  var lastHiddenAt = 0;
  function faceId() { try { return localStorage.getItem(FACE_KEY) || ''; } catch (e) { return ''; } }
  function faceOn() { return !!faceId(); }

  var PIN_KEY = 'claude-usage-pin';
  var lights = [];
  var lightsLoading = false;
  var lightMsg = $('lightMsg');

  function getPin() { if (faceOn()) return memPin; try { return localStorage.getItem(PIN_KEY) || ''; } catch (e) { return ''; } }
  function setPin(p) { if (faceOn()) { memPin = p || ''; return; } try { if (p) localStorage.setItem(PIN_KEY, p); else localStorage.removeItem(PIN_KEY); } catch (e) {} }

  async function api(path, opts) {
    opts = opts || {};
    if (faceOn() && !memPin) return { status: 401, data: { error: 'Locked' } }; // locked: no network until Face ID or PIN
    var headers = { 'x-pin': getPin() };
    if (opts.body) headers['content-type'] = 'application/json';
    try {
      var r = await fetch(path, { method: opts.method || 'GET', headers: headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
      var data = {};
      try { data = await r.json(); } catch (e) {}
      if (r.status === 401 && faceOn() && memPin) { showLock(); } // session ended (for example the server restarted)
      if (r.status === 200 && getPin() && !opts.quiet) startWelcome(); // first successful login this launch
      if (r.status === 200 && getPin() && window.whatsNew) window.whatsNew(); // signed in: once per update, "You're on the new version"
      return { status: r.status, data: data };
    } catch (e) {
      return { status: 0, data: { error: 'No connection. Check your internet and try again.' } };
    }
  }

  /* ---------- Face ID: unlock, set up, turn off ---------- */
  var b64 = {
    enc: function (buf) { var b = new Uint8Array(buf), t = ''; for (var i = 0; i < b.length; i++) t += String.fromCharCode(b[i]); return btoa(t).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); },
    dec: function (str) { str = str.replace(/-/g, '+').replace(/_/g, '/'); while (str.length % 4) str += '='; var t = atob(str), a = new Uint8Array(t.length); for (var i = 0; i < t.length; i++) a[i] = t.charCodeAt(i); return a.buffer; }
  };
  var lockEl = $('lock');
  var unlocking = false;
  function setLockMsg(t) { $('lkMsg').textContent = t || ''; }
  function showLock() { memPin = ''; lockEl.hidden = false; setLockMsg(''); }
  function afterUnlock() {
    lockEl.hidden = true; setLockMsg('');
    refreshQuick(); pullUsage(); loadWeather(false);
    if ($('view-stats').classList.contains('active')) loadServer();
    if (['view-lights', 'view-main', 'view-auto'].some(function (v) { return $(v).classList.contains('active'); })) loadLights({ silent: true });
    if (sky) { sky.at = {}; skyLoadMain(); }
    loadRequests(true);
  }
  async function faceLogin() { // asks Face ID, returns a session token
    var o = await (await fetch('/api/passkey/options', { method: 'POST' })).json();
    if (!o.ids || !o.ids.length) throw new Error('Face ID is not set up on the server. Use your PIN.');
    var cred = await navigator.credentials.get({ publicKey: {
      challenge: b64.dec(o.challenge), rpId: location.hostname, userVerification: 'required', timeout: 60000,
      allowCredentials: o.ids.map(function (id) { return { type: 'public-key', id: b64.dec(id) }; })
    } });
    var res = await fetch('/api/passkey/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
      id: b64.enc(cred.rawId), clientDataJSON: b64.enc(cred.response.clientDataJSON),
      authenticatorData: b64.enc(cred.response.authenticatorData), signature: b64.enc(cred.response.signature)
    }) });
    var j = {};
    try { j = await res.json(); } catch (e) {}
    if (!res.ok || !j.token) throw new Error(j.error || 'Face ID check failed');
    return j.token;
  }
  async function unlockFace(auto) {
    if (unlocking) return;
    unlocking = true;
    if (!auto) setLockMsg('Checking\u2026');
    try {
      memPin = await faceLogin();
      afterUnlock();
    } catch (e) {
      setLockMsg(e && e.name === 'NotAllowedError' ? (auto ? '' : 'Face ID was cancelled. Tap to try again.') : ((e && e.message) || 'Could not use Face ID.'));
    } finally { unlocking = false; }
  }
  async function unlockPin() {
    var pin = await askInput({ title: 'Enter PIN', hint: 'The APP_PIN from Railway.', label: 'PIN', type: 'password', ok: 'Unlock' });
    if (!pin) return;
    var r = await fetch('/api/settings', { headers: { 'x-pin': pin } });
    if (r.status === 200) { memPin = pin; afterUnlock(); }
    else setLockMsg(r.status === 429 ? 'Too many tries. Wait 10 minutes.' : 'Wrong PIN.');
  }
  $('lkFace').addEventListener('click', function () { unlockFace(false); });
  $('lkPin').addEventListener('click', unlockPin);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { lastHiddenAt = Date.now(); return; }
    if (faceOn() && memPin && lastHiddenAt && Date.now() - lastHiddenAt > 5 * 60 * 1000) { showLock(); unlockFace(true); }
  });

  async function setupFace() {
    if (!window.PublicKeyCredential || !navigator.credentials) { toast('This browser does not support Face ID login'); return; }
    var o = await api('/api/passkey/register-options', { method: 'POST', body: {} });
    if (o.status !== 200) { toast(o.data.error || 'Could not start Face ID setup'); return; }
    try {
      var cred = await navigator.credentials.create({ publicKey: {
        challenge: b64.dec(o.data.challenge), rp: { name: 'Jarvis', id: location.hostname },
        user: { id: new TextEncoder().encode('jarvis-owner'), name: 'luis', displayName: 'Luis' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
        attestation: 'none', timeout: 60000
      } });
      var r = await api('/api/passkey/register', { method: 'POST', body: { id: b64.enc(cred.rawId), clientDataJSON: b64.enc(cred.response.clientDataJSON), attestationObject: b64.enc(cred.response.attestationObject), name: 'iPhone' } });
      if (r.status !== 200) { toast(r.data.error || 'Could not save Face ID'); return; }
      // Prove it works before this phone forgets the PIN
      try { localStorage.setItem(FACE_KEY, b64.enc(cred.rawId)); } catch (e) {}
      try { memPin = await faceLogin(); }
      catch (e) { try { localStorage.removeItem(FACE_KEY); } catch (x) {} memPin = ''; toast('Face ID check failed. Your PIN is kept.'); return; }
      try { localStorage.removeItem(PIN_KEY); } catch (e) {}
      toast('Face ID is on');
      loadSettings();
    } catch (e) {
      toast(e && e.name === 'NotAllowedError' ? 'Face ID was cancelled' : ((e && e.message) || 'Could not set up Face ID'));
    }
  }
  async function turnOffFace() {
    var id = faceId();
    await api('/api/passkey/remove', { method: 'POST', body: { id: id } });
    try { localStorage.removeItem(FACE_KEY); } catch (e) {}
    memPin = '';
    closeSettings();
    lastServer = null; lastLog = null; lastHealth = null; renderStats(null); renderQuick();
    toast('Face ID is off. Enter your PIN again.');
    loadLights();
  }

  function showMsg(text, btnLabel, onBtn) {
    lightMsg.textContent = '';
    var p = document.createElement('p');
    p.textContent = text;
    lightMsg.appendChild(p);
    if (btnLabel) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn solid';
      b.textContent = btnLabel;
      b.addEventListener('click', onBtn);
      lightMsg.appendChild(b);
    }
    lightMsg.hidden = false;
  }
  function hideMsg() { lightMsg.hidden = true; }

  function subText(l) {
    if (!l.available) return 'Offline';
    if (!l.on) return 'Off';
    var s = l.canDim && l.brightness != null ? 'On · ' + l.brightness + '%' : 'On';
    if (l.mode === 'color' && l.canColor) s += ' · Color';
    else if (l.canTemp && l.temp) s += ' · ' + l.temp + ' K';
    return s;
  }

  /* ---------- the lights page ---------- */
  function bigSub(l) {
    if (!l.available) return 'Offline';
    var s = l.mode === 'color' && l.canColor && l.color ? 'Color ' + hex(l.color) : l.canTemp && l.temp ? l.temp + ' K white' : 'White';
    return l.on ? s : 'Off · ' + s;
  }
  var SEL_KEY = 'claude-usage-light';
  var selId = '';
  try { selId = localStorage.getItem(SEL_KEY) || ''; } catch (e) {}
  var NAMES_KEY = 'claude-usage-names';
  var names = {};
  try { names = JSON.parse(localStorage.getItem(NAMES_KEY) || '{}') || {}; } catch (e) { names = {}; }
  // Names you typed in the app replace the Hubspace names (only here, Hubspace itself is untouched)
  function applyName(l) { l.rawName = l.name; if (names[l.id]) l.name = names[l.id]; return l; }
  async function renameLight(l) {
    var v = await askInput({ title: 'Rename light', hint: 'Only changes the name in this app. Type the original name (' + l.rawName + ') to go back.', label: 'Name', ok: 'Save', value: l.name, max: 40 });
    if (!v) return;
    if (v === l.rawName) delete names[l.id]; else names[l.id] = v;
    try { localStorage.setItem(NAMES_KEY, JSON.stringify(names)); } catch (e) {}
    l.name = v;
    renderLights();
  }
  var schedules = {};
  var scheduleTz = 'America/Tijuana';
  var viewEl = $('view-lights');

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function fmt12(hm) {
    var p = String(hm || '').split(':'), h = Number(p[0]);
    return ((h % 12) || 12) + ':' + p[1] + ' ' + (h >= 12 ? 'PM' : 'AM');
  }
  function say(title, sub, color) {
    toast(sub ? title + ' · ' + sub : title);
  }

  // What the lamp picture shows for a light's state
  function lampState(l) {
    if (!l || !l.available || !l.on) return { rgb: '84,84,90', glow: 0, g: 'rgb(172,172,174)' };
    var c = l.mode === 'color' && l.color ? l.color : (l.canTemp ? kelvinToRgb(l.temp || 3000) : { r: 255, g: 214, b: 150 });
    var b = l.canDim && l.brightness != null ? l.brightness : 100;
    // the page glow uses a richer tint than the real light, so warm-to-cool white still reads on a white page
    var t = l.mode === 'color' && l.color ? l.color : glowTone(l.canTemp ? (l.temp || 3000) : 2700);
    var k = 0.3 + 0.7 * b / 100;
    var g = [172 + (t.r - 172) * k, 172 + (t.g - 172) * k, 170 + (t.b - 170) * k].map(Math.round);
    return { rgb: c.r + ',' + c.g + ',' + c.b, glow: Math.round((0.3 + 0.7 * b / 100) * 100) / 100, g: 'rgb(' + g.join(',') + ')' };
  }
  var GLOW = [[2200, [255, 138, 61]], [3000, [255, 197, 61]], [4100, [223, 240, 58]], [5000, [159, 227, 201]], [6500, [127, 178, 255]]];
  function glowTone(k) {
    if (k <= GLOW[0][0]) return { r: GLOW[0][1][0], g: GLOW[0][1][1], b: GLOW[0][1][2] };
    for (var i = 1; i < GLOW.length; i++) {
      if (k <= GLOW[i][0]) {
        var a = GLOW[i - 1], z = GLOW[i], f = (k - a[0]) / (z[0] - a[0]);
        return { r: Math.round(a[1][0] + (z[1][0] - a[1][0]) * f), g: Math.round(a[1][1] + (z[1][1] - a[1][1]) * f), b: Math.round(a[1][2] + (z[1][2] - a[1][2]) * f) };
      }
    }
    var e = GLOW[GLOW.length - 1][1];
    return { r: e[0], g: e[1], b: e[2] };
  }
  function paintLamp(st) {
    viewEl.style.setProperty('--lamp-rgb', st.rgb);
    viewEl.style.setProperty('--glow', st.glow);
    if (st.g) viewEl.style.setProperty('--gc', st.g);
    viewEl.classList.toggle('lv-off', !st.glow); // light off or offline: the page goes dark
  }

  var ICO = {
    board: '<rect x="5" y="4" width="14" height="17" rx="2.5"/><path d="M9 3.5h6v2H9zM8.5 10h7M8.5 13.5h7M8.5 17h4"/>',
    power: '<path d="M12 3v8"/><path d="M6.3 6.8a8 8 0 1 0 11.4 0"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
    therm: '<path d="M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0z"/>',
    palette: '<path d="M12 3a9 9 0 0 0 0 18c1.2 0 1.8-.8 1.8-1.7 0-1.2-1-1.6-1-2.6 0-1 .8-1.7 1.8-1.7H17a4 4 0 0 0 4-4C21 6.6 17 3 12 3z"/><circle cx="7.5" cy="11" r="1.1"/><circle cx="10" cy="7.3" r="1.1"/><circle cx="14.5" cy="7.3" r="1.1"/>',
    book: '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H10a2 2 0 0 1 2 2v13a1.5 1.5 0 0 0-1.5-1.5H4zM20 5.5A1.5 1.5 0 0 0 18.5 4H14a2 2 0 0 0-2 2v13a1.5 1.5 0 0 1 1.5-1.5H20z"/>',
    sofa: '<path d="M5 11V8a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v3"/><path d="M3 13a2 2 0 0 1 4 0v2h10v-2a2 2 0 0 1 4 0v5H3z"/><path d="M5 18v2M19 18v2"/>',
    focus: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".6"/>',
    film: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M7 5v14M17 5v14M3 9.5h4M3 14.5h4M17 9.5h4M17 14.5h4"/>',
    moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    bolt: '<path d="M13 2.5 5 13.5h6l-1 8 8-11h-6z"/>',
    spark: '<path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9z"/><path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
    home: '<path d="M4 11.5 12 5l8 6.5"/><path d="M6.5 9.8V19h11V9.8"/><path d="M10.2 19v-5h3.6v5"/>',
    leave: '<path d="M13.5 4.5H6.5v15h7"/><path d="M10.5 12h10"/><path d="M17.5 8.8 20.7 12l-3.2 3.2"/>',
    play: '<path d="M8.5 6.2v11.6L18 12z" fill="currentColor"/>',
    bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3z"/>',
    chart: '<path d="M5 20v-7M12 20V5M19 20v-11"/>',
    plane: '<path d="M12 2.8c.8 0 1.4.8 1.4 1.8v4.6l7.1 4.3v2l-7.1-2.2v4.4l2.3 1.7v1.8L12 20.1l-3.7 1.1v-1.8l2.3-1.7v-4.4l-7.1 2.2v-2l7.1-4.3V4.6c0-1 .6-1.8 1.4-1.8z"/>',
    rocket: '<path d="M12 2.5c2.9 2.2 4.4 5.4 4.4 9.3V16H7.6v-4.2c0-3.9 1.5-7.1 4.4-9.3z"/><circle cx="12" cy="9.6" r="1.6"/><path d="M7.6 12.6 5 15.3V19l2.6-1.6M16.4 12.6 19 15.3V19l-2.6-1.6M10.2 18.6 12 21.5l1.8-2.9"/>',
    sat: '<path d="M2.5 12h19"/><rect x="3" y="6.5" width="4.2" height="11" rx=".6"/><rect x="16.8" y="6.5" width="4.2" height="11" rx=".6"/><rect x="9.6" y="9.3" width="4.8" height="5.4" rx="1.2"/>',
    music: '<path d="M9 18V5.6l11-2.1V16"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
    inbox: '<path d="M4 13.5 6.3 6.2A1.8 1.8 0 0 1 8 5h8a1.8 1.8 0 0 1 1.7 1.2l2.3 7.3V18a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18z"/><path d="M4 13.5h4.5l1.2 2h4.6l1.2-2H20"/>'
  };
  function ico(k) { var s = el('span', 'lv-ic'); s.innerHTML = '<svg viewBox="0 0 24 24">' + ICO[k] + '</svg>'; return s; }

  // A labelled slider. onLive runs on every move (preview), onSet when you let go (sends it).
  function slider(o) {
    var wrap = el('div', 'lv-sl');
    var row = el('div', 'lv-row');
    var val = el('span', 'num', o.fmt(o.value));
    row.appendChild(el('span', '', o.label));
    row.appendChild(val);
    var r = document.createElement('input');
    r.type = 'range';
    r.className = 'lv-range ' + o.cls;
    r.min = o.min; r.max = o.max; r.step = o.step || 1; r.value = o.value;
    r.setAttribute('aria-label', o.label);
    function paint() {
      var v = Number(r.value);
      val.textContent = o.fmt(v);
      r.style.setProperty('--pct', ((v - o.min) / (o.max - o.min) * 100) + '%');
      if (o.thumb) r.style.setProperty('--thumb', o.thumb(v));
    }
    r.addEventListener('input', function () { paint(); o.onLive(Number(r.value)); });
    r.addEventListener('change', function () { o.onSet(Number(r.value)); });
    paint();
    wrap.appendChild(row);
    wrap.appendChild(r);
    return wrap;
  }
  // One dark glass row: round icon on the left, the control on the right
  function ctlRow(icon, body) {
    var r = el('div', 'lv-card lv-rowc');
    r.appendChild(ico(icon));
    var b = el('div', 'lv-body');
    body.forEach(function (n) { b.appendChild(n); });
    r.appendChild(b);
    return r;
  }

  var SWATCHES = [{ r: 255, g: 0, b: 64 }, { r: 255, g: 149, b: 0 }, { r: 255, g: 214, b: 10 }, { r: 52, g: 199, b: 89 }, { r: 10, g: 132, b: 255 }, { r: 175, g: 82, b: 222 }];
  function sameColor(a, b) { return !!a && !!b && a.r === b.r && a.g === b.g && a.b === b.b; }

  function buildControls(l) {
    var box = $('lvControls');
    box.textContent = '';
    var sw = el('button', 'lv-switch');
    sw.type = 'button';
    sw.disabled = !l.available;
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', l.on && l.available ? 'true' : 'false');
    sw.setAttribute('aria-label', l.name + ' power');
    sw.addEventListener('click', function () { setLight(l.id, { on: !l.on }); });
    var head = el('div', 'lv-row');
    head.appendChild(el('div', 'lv-h', 'Power'));
    head.appendChild(sw);
    var pr = ctlRow('power', [head]);
    box.appendChild(pr);
    if (!l.available) { pr.querySelector('.lv-body').appendChild(el('p', 'lv-note', 'This light is offline.')); return; }

    // Live preview: remembers every slider you've touched so they combine (color + brightness together)
    var pv = { on: true };
    function preview(patch) { Object.assign(pv, patch); var s = Object.assign({}, l, pv); paintLamp(lampState(s)); paintBig(s); }

    if (l.canDim) {
      box.appendChild(ctlRow('sun', [slider({
        label: 'Brightness', cls: 'bri', min: 1, max: 100, value: l.brightness || 100, fmt: function (v) { return v + '%'; },
        onLive: function (v) { preview({ brightness: v }); },
        onSet: function (v) { setLight(l.id, { on: true, brightness: v }); }
      })]));
    }
    if (l.canTemp) {
      var tmin = l.tempMin || 2000, tmax = l.tempMax || 6500;
      box.appendChild(ctlRow('therm', [slider({
        label: 'White temperature', cls: 'temp', min: tmin, max: tmax, step: (tmax - tmin) >= 1000 ? 100 : 50,
        value: clamp(l.temp || Math.round((tmin + tmax) / 2 / 100) * 100, tmin, tmax),
        fmt: function (v) { return v + ' K'; },
        thumb: function (v) { return css(kelvinToRgb(v)); },
        onLive: function (v) { preview({ mode: 'white', temp: v }); },
        onSet: function (v) { setLight(l.id, { on: true, temperature: v }); }
      })]));
    }
    if (l.canColor) {
      var sws = el('div', 'lv-sws');
      SWATCHES.forEach(function (c) {
        var b = el('button', 'lv-sw');
        b.type = 'button';
        b.style.background = css(c);
        b.setAttribute('aria-label', 'Color ' + hex(c));
        b.setAttribute('aria-pressed', l.mode === 'color' && sameColor(l.color, c) ? 'true' : 'false');
        b.addEventListener('click', function () { setLight(l.id, { on: true, color: c }); });
        sws.appendChild(b);
      });
      var hue = l.color ? rgbToHsv(l.color.r, l.color.g, l.color.b).h : 30;
      box.appendChild(ctlRow('palette', [slider({
        label: 'Color', cls: 'hue', min: 0, max: 360, value: hue,
        fmt: function (v) { return l.mode === 'color' || pv.mode === 'color' ? hex(hsvToRgb(v, 100, 100)) : 'White'; },
        thumb: function (v) { return css(hsvToRgb(v, 100, 100)); },
        onLive: function (v) { preview({ mode: 'color', color: hsvToRgb(v, 100, 100) }); },
        onSet: function (v) { setLight(l.id, { on: true, color: hsvToRgb(v, 100, 100) }); }
      }), sws]));
    }
  }

  // The big brightness number. Drag sideways on it (or use the arrow keys) to dim; it sends when you let go.
  function paintBig(l) {
    var b = $('lvBig');
    var show = l && l.available && l.on;
    b.textContent = !l || !l.available ? 'Offline' : show ? (l.canDim && l.brightness != null ? l.brightness + '%' : 'On') : 'Off';
    b.classList.toggle('long', !l || !l.available);
    b.setAttribute('aria-valuenow', l && l.brightness != null ? l.brightness : 0);
    b.setAttribute('aria-valuetext', b.textContent);
  }
  (function () {
    var big = $('lvBig'), drag = null;
    function cur() { return lights.filter(function (x) { return x.id === selId; })[0]; }
    big.addEventListener('pointerdown', function (e) {
      var l = cur();
      if (!l || !l.available || !l.canDim) return;
      drag = { x: e.clientX, b: l.on ? (l.brightness || 100) : 1, v: null };
      big.setPointerCapture(e.pointerId);
    });
    big.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var dx = e.clientX - drag.x;
      if (Math.abs(dx) < 5 && drag.v == null) return;
      drag.v = clamp(Math.round(drag.b + dx / 3), 1, 100);
      var s = Object.assign({}, cur(), { on: true, brightness: drag.v });
      paintBig(s); paintLamp(lampState(s));
    });
    function end() {
      if (!drag) return;
      var d = drag, l = cur();
      drag = null;
      if (d.v != null && l) setLight(l.id, { on: true, brightness: d.v });
    }
    big.addEventListener('pointerup', end);
    big.addEventListener('pointercancel', end);
    big.addEventListener('keydown', function (e) {
      var l = cur();
      if (!l || !l.available) return;
      var step = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }[e.key];
      if (step && l.canDim) { e.preventDefault(); setLight(l.id, { on: true, brightness: clamp((l.on ? l.brightness || 100 : 0) + step, 1, 100) }); }
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setLight(l.id, { on: !l.on }); }
    });
  })();

  // White temperature: one long pill slider, warm on the left to cool on the right,
  // with small Kelvin numbers under it (tap a number to jump to it)
  var TEMPS = [2200, 2700, 3000, 3500, 4100, 5000, 6500];
  function buildTemps(l) {
    var box = $('lvTemps');
    box.textContent = '';
    box.hidden = !l.canTemp || !l.available;
    if (box.hidden) return;
    var tmin = l.tempMin || 2000, tmax = l.tempMax || 6500, span = tmax - tmin;
    var white = l.mode !== 'color';
    var k0 = clamp(l.temp || Math.round((tmin + tmax) / 2 / 100) * 100, tmin, tmax);
    var frac = function (k) { return (k - tmin) / span; };
    // the bar's colours, sampled across this light's range
    var stops = [];
    for (var i = 0; i <= 10; i++) stops.push(css(glowTone(tmin + span * i / 10)) + ' ' + (i * 10) + '%');
    box.style.setProperty('--ktrk', 'linear-gradient(90deg,' + stops.join(',') + ')');
    box.classList.toggle('idle', !white);

    var r = document.createElement('input');
    r.type = 'range';
    r.className = 'lv-kr';
    r.min = tmin; r.max = tmax; r.step = span >= 1000 ? 100 : 50; r.value = k0;
    r.setAttribute('aria-label', 'White temperature');

    // the numbers: both ends plus the presets in between, skipping any that would crowd
    var marks = [tmin].concat(TEMPS.filter(function (k) { return k > tmin + 50 && k < tmax - 50; }), [tmax]);
    var shown = [];
    marks.forEach(function (k, n) {
      var prev = shown[shown.length - 1];
      if (prev == null || frac(k) - frac(prev) >= 0.09) { shown.push(k); return; }
      if (n === marks.length - 1 && shown.length > 1) { shown.pop(); shown.push(k); } // keep the right end
    });
    var tk = el('div', 'lv-kt');
    var btns = shown.map(function (k) {
      var b = el('button', 'num', String(k));
      b.type = 'button';
      b.style.setProperty('--x', frac(k));
      b.setAttribute('aria-label', 'Set ' + k + ' K');
      b.addEventListener('click', function () { setLight(l.id, { on: true, temperature: k }); });
      tk.appendChild(b);
      return b;
    });
    function paint(k, on) {
      box.style.setProperty('--kc', css(glowTone(k)));
      var near = null;
      if (on) shown.forEach(function (m) { if (Math.abs(m - k) <= 250 && (near == null || Math.abs(m - k) < Math.abs(near - k))) near = m; });
      btns.forEach(function (b, n) { b.setAttribute('aria-pressed', shown[n] === near ? 'true' : 'false'); });
    }
    r.addEventListener('input', function () {
      var k = Number(r.value), s = Object.assign({}, l, { mode: 'white', temp: k });
      box.classList.remove('idle');
      paint(k, true);
      paintLamp(lampState(s)); paintBig(s); $('lvSub').textContent = bigSub(s);
    });
    r.addEventListener('change', function () { setLight(l.id, { on: true, temperature: Number(r.value) }); });
    paint(k0, white);
    box.appendChild(r);
    box.appendChild(tk);
  }

  /* ---------- Lights > Stats for one light ----------
     Real numbers: time on per day and per hour, connection, Hubspace response time.
     Estimates, labelled on the page: energy use (Hubspace doesn't report power) and bulb life used. */
  var lsTimer = null, lsId = null;
  function openLightStats() {
    var l = lights.filter(function (x) { return x.id === selId; })[0];
    if (!l) return;
    lsId = l.id;
    document.querySelectorAll('.view').forEach(function (v) { v.classList.toggle('active', v.id === 'view-lstats'); });
    document.documentElement.classList.add('lights-active');
    window.scrollTo(0, 0);
    $('lsTitle').textContent = 'Stats for ' + l.name;
    $('lsBody').textContent = '';
    $('lsBody').appendChild(el('p', 'ls-note', 'Loading…'));
    loadLightStats();
    clearInterval(lsTimer);
    lsTimer = setInterval(function () { if (!document.hidden && $('view-lstats').classList.contains('active')) loadLightStats(); }, 60000);
  }
  $('lvStatsBtn').addEventListener('click', function () { navTo(openLightStats, 'fwd'); });
  $('lsBack').addEventListener('click', function () { navTo(function () { clearInterval(lsTimer); lsTimer = null; goTab('lights'); }, 'back'); });
  async function loadLightStats() {
    var id = lsId;
    var r = await api('/api/lightstats?id=' + encodeURIComponent(id) + '&days=30', { quiet: true });
    if (id !== lsId || !$('view-lstats').classList.contains('active')) return;
    if (r.status !== 200 || !r.data || !Array.isArray(r.data.days) || !r.data.assume) {
      $('lsBody').textContent = '';
      $('lsBody').appendChild(el('p', 'ls-note', (r.data && r.data.error) || 'Could not load the stats. Pull down to try again.'));
      return;
    }
    renderLightStats(r.data);
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function hms(sec) { sec = Math.max(0, Math.round(sec || 0)); return pad2(Math.floor(sec / 3600)) + ':' + pad2(Math.floor(sec % 3600 / 60)) + ':' + pad2(sec % 60); }
  function hmShort(sec) { var m = Math.round((sec || 0) / 60); return m < 60 ? m + ' min' : Math.floor(m / 60) + ' h ' + (m % 60) + ' min'; }
  function fmtKwh(v) { return !v ? '0' : v < 0.1 ? v.toFixed(3) : v < 10 ? v.toFixed(2) : v.toFixed(1); }
  function dayName(date, wd) { return new Date(date + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: wd ? 'short' : undefined, month: 'short', day: 'numeric' }); }
  function hourRange(h) {
    var a = (h % 12) || 12, b = ((h + 1) % 12) || 12, pa = h < 12 ? 'AM' : 'PM', pb = (h + 1) % 24 < 12 ? 'AM' : 'PM';
    return pa === pb ? a + '–' + b + ' ' + pb : a + ' ' + pa + '–' + b + ' ' + pb;
  }
  function lsNiceMax(v) {
    if (!(v > 0)) return 1;
    var p = Math.pow(10, Math.floor(Math.log10(v))), m = v / p;
    return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
  }
  // Bar chart with a tooltip. Touch a bar (or slide a finger across) to read it.
  // values: number, null (no data that day/hour) or undefined (still to come)
  function barChart(o) {
    var wrap = el('div', 'ls-chart');
    wrap.style.setProperty('--ac', o.color);
    var plot = el('div', 'ls-plot');
    var grid = el('div', 'ls-grid');
    grid.appendChild(el('span', '', o.yTop));
    grid.appendChild(el('span', 'z', '0'));
    var bars = el('div', 'ls-bars');
    var nodes = o.values.map(function (v) {
      var b = el('i', v === undefined ? 'fut' : v === null ? 'none' : '');
      if (typeof v === 'number') b.style.height = (v > 0 ? Math.max(3, Math.min(100, v / o.max * 100)) : 0) + '%';
      bars.appendChild(b);
      return b;
    });
    var tip = el('div', 'ls-tip');
    tip.hidden = true;
    plot.appendChild(grid); plot.appendChild(bars); plot.appendChild(tip);
    function select(i, touched) {
      var t = o.tip(i);
      if (!t) return;
      nodes.forEach(function (n, k) { n.classList.toggle('on', k === i); });
      if (touched) bars.classList.add('picked'); // dim the other bars only once you touch the chart
      tip.textContent = '';
      tip.appendChild(el('b', '', t[0]));
      tip.appendChild(el('span', '', t[1]));
      tip.hidden = false;
      var n = nodes[i], x = bars.offsetLeft + n.offsetLeft + n.offsetWidth / 2, w = tip.offsetWidth;
      tip.style.left = Math.max(0, Math.min(bars.offsetLeft + bars.offsetWidth - w, x - w / 2)) + 'px';
    }
    function at(e) {
      var r = bars.getBoundingClientRect();
      return Math.max(0, Math.min(nodes.length - 1, Math.floor((e.clientX - r.left) / r.width * nodes.length)));
    }
    plot.addEventListener('pointerdown', function (e) { select(at(e), true); });
    plot.addEventListener('pointermove', function (e) { if (e.pointerType === 'touch' || e.buttons) select(at(e), true); });
    var xl = el('div', 'ls-x');
    o.labels.forEach(function (L) {
      var sp = el('span', L[0] < 0.08 ? 'l' : L[0] > 0.92 ? 'r' : '', L[1]);
      sp.style.left = (L[0] * 100) + '%';
      xl.appendChild(sp);
    });
    wrap.appendChild(plot);
    wrap.appendChild(xl);
    if (o.sel != null) requestAnimationFrame(function () { select(o.sel); });
    return wrap;
  }
  function lsHead(title, sub) {
    var h = el('div', 'ls-h');
    h.appendChild(el('b', '', title));
    if (sub) h.appendChild(el('span', '', sub));
    return h;
  }
  function lsBig(value, unit, label) {
    var b = el('div', 'ls-big');
    if (label) b.appendChild(el('em', '', label));
    b.appendChild(document.createTextNode(value));
    if (unit) b.appendChild(el('small', '', unit));
    return b;
  }
  // kWh per day for one light: logged share of rated power x the bulb's wattage (or the one set on the stats page)
  function lsEnergy(d) {
    var own = Number(localStorage.getItem('ls-watts-' + d.id));
    var W = own > 0 ? own : d.assume.watts;
    var kwh = d.days.map(function (x) { return x.onSec == null ? null : x.onSec / 3600 * (x.pw == null ? 100 : x.pw) / 100 * W / 1000; });
    return { own: own, W: W, kwh: kwh, total: kwh.reduce(function (a, v) { return a + (v || 0); }, 0) };
  }
  function renderLightStats(d) {
    var l = lights.filter(function (x) { return x.id === d.id; })[0] || {};
    var ac = css(l.mode === 'color' && l.color ? l.color : glowTone(l.canTemp ? (l.temp || 3000) : 2700));
    var en = lsEnergy(d), own = en.own, W = en.W, n = d.days.length, last = n - 1;
    var wFrom = own > 0 ? 'set by you' : d.assume.from === 'model' ? 'rated, from the model' : d.assume.from === 'match' ? 'rated · best match, Hubspace gives no model' : 'typical LED; model not known';
    var body = $('lsBody');
    body.textContent = '';

    // Energy consumption: kWh per day (estimate)
    var kwh = en.kwh, total = en.total;
    var emax = lsNiceMax(Math.max.apply(null, kwh.map(function (v) { return v || 0; })));
    var c1 = el('section', 'ls-card');
    c1.appendChild(lsHead('Energy consumption', 'Last ' + n + ' days'));
    c1.appendChild(lsBig(fmtKwh(total), 'kWh', 'Estimated total'));
    var mid = Math.floor(n / 2);
    c1.appendChild(barChart({
      values: kwh, max: emax, color: ac, yTop: fmtKwh(emax), sel: last,
      tip: function (i) {
        var x = d.days[i], name = i === last ? 'Today' : dayName(x.date, true);
        return x.onSec == null ? [name, 'No data'] : [name, fmtKwh(kwh[i]) + ' kWh · ' + hmShort(x.onSec) + ' on'];
      },
      labels: [[0.5 / n, dayName(d.days[0].date)], [(mid + 0.5) / n, dayName(d.days[mid].date)], [(last + 0.5) / n, 'Today']]
    }));
    // the bulb and its wattage: tap to change it
    var bulb = d.assume.bulb || (d.light && (d.light.model || d.light.product) ? [d.light.maker, d.light.model || d.light.product].filter(Boolean).join(' ') : 'Your bulb');
    var wb = el('button', 'ls-watts');
    wb.type = 'button';
    var wt = el('div');
    wt.appendChild(el('b', '', bulb));
    wt.appendChild(el('small', '', wFrom + ' · tap to change'));
    wb.appendChild(wt);
    wb.appendChild(el('span', '', W + ' W'));
    wb.addEventListener('click', function () {
      var v = prompt('Bulb wattage in watts (on the box or bulb). Leave empty to use ' + d.assume.watts + ' W.', own > 0 ? own : '');
      if (v === null) return;
      var w = parseFloat(String(v).replace(',', '.'));
      if (w > 0 && w <= 500) localStorage.setItem('ls-watts-' + d.id, String(Math.round(w * 10) / 10));
      else localStorage.removeItem('ls-watts-' + d.id);
      renderLightStats(d);
      mainEnergyAt = 0;
    });
    c1.appendChild(wb);
    var older = d.days.some(function (x) { return x.onSec > 0 && x.pw == null; });
    c1.appendChild(el('p', 'ls-foot', 'Estimate: the bulb’s wattage × its brightness, logged every minute from the light’s real state. Color mode counts about ' +
      Math.round(d.assume.colorShare * 100) + '% of full power. Hubspace doesn’t report power use, and standby power while off isn’t included.' +
      (older ? ' Days before this tracking started count as full power.' : '')));
    body.appendChild(c1);

    // Active time today: minutes on per hour (real)
    var nowH = Math.floor(d.nowMin / 60), sinceH = Math.floor(d.hourSince / 60);
    var mins = d.hours.map(function (sec, h) { return h > nowH ? undefined : h < sinceH ? null : Math.min(60, sec / 60); });
    var c2 = el('section', 'ls-card');
    c2.appendChild(lsHead('Active time', 'Today'));
    c2.appendChild(lsBig(hms(d.todayOnSec), '', 'Total active time'));
    c2.appendChild(barChart({
      values: mins, max: 60, color: ac, yTop: '60 min', sel: nowH,
      tip: function (h) { var v = mins[h]; return v === undefined ? null : [hourRange(h), v === null ? 'Not recorded' : Math.round(v) + ' min']; },
      labels: [[0.5 / 24, '12 AM'], [6.5 / 24, '6 AM'], [12.5 / 24, '12 PM'], [18.5 / 24, '6 PM']]
    }));
    if (d.hourSince > 0) c2.appendChild(el('p', 'ls-foot', 'Hour-by-hour times start at ' + fmt12(pad2(sinceH) + ':' + pad2(d.hourSince % 60)) + ' today, when tracking began. The total covers the whole day.'));
    body.appendChild(c2);

    // Bulb health: what Hubspace does tell us, plus a clearly marked estimate
    var c3 = el('section', 'ls-card');
    c3.appendChild(lsHead('Bulb health'));
    var rows = el('div', 'ls-rows');
    function row(name, sub, value, cls) {
      var r = el('div', 'ls-r'), t = el('div');
      t.appendChild(el('b', '', name));
      if (sub) t.appendChild(el('small', '', sub));
      r.appendChild(t);
      r.appendChild(el('span', cls || '', value));
      rows.appendChild(r);
    }
    var online = d.light ? d.light.available : l.available;
    row('Connection', 'From Hubspace', online ? 'Online' : 'Offline', online ? 'ok' : 'bad');
    row('Hubspace response', 'Slowest 5% today', d.hubspaceP95 != null ? d.hubspaceP95 + ' ms' : '—');
    var hrs = d.totalOnSec / 3600;
    row('Time on', 'Since ' + dayName(d.since), (hrs < 10 ? hrs.toFixed(1) : Math.round(hrs)) + ' h');
    var used = hrs / d.assume.ratedHours * 100;
    row('Rated life used', 'Estimate · ' + d.assume.ratedHours.toLocaleString('en-US') + ' h LED', (used < 1 ? used.toFixed(2) : used.toFixed(1)) + '%');
    if (d.lastCommand) row('Last change', 'From this app or Claude', new Date(d.lastCommand).toLocaleTimeString('en-US', { timeZone: 'America/Tijuana', hour: 'numeric', minute: '2-digit' }));
    c3.appendChild(rows);
    c3.appendChild(el('p', 'ls-foot', 'Hubspace doesn’t report bulb health. Connection and response time are real; life used is an estimate from hours on.'));
    body.appendChild(c3);
  }

  /* ---------- Main page (HOME): greeting and four cards: Room, Automations, Energy, Scenes ---------- */
  var OWNER = 'Luis';
  var mainEnergy = null, mainEnergyAt = 0;
  function greeting() {
    var h = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Tijuana', hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
    return h >= 5 && h < 12 ? 'Good morning' : h >= 12 && h < 17 ? 'Good afternoon' : 'Good evening';
  }
  function hmTiny(hm) { var p = String(hm || '').split(':'), h = Number(p[0]); return ((h % 12) || 12) + (p[1] && p[1] !== '00' ? ':' + p[1] : '') + ' ' + (h >= 12 ? 'PM' : 'AM'); }
  // Show one of the HOME pages (main, Automations) and leave the Lights/Stats state behind
  function homeView(id) {
    document.querySelectorAll('.view').forEach(function (v) { v.classList.toggle('active', v.id === id); });
    document.documentElement.classList.remove('lights-active');
    clearInterval(lsTimer); lsTimer = null;
    window.scrollTo(0, 0);
  }
  function showMain() {
    homeView('view-main');
    renderMain();
    loadRequests();
    if (getPin() && !lights.length) loadLights({ silent: true });
    loadMainEnergy();
    if (getPin() && Date.now() - lastWxAt > 5 * 60 * 1000) loadWeather(false);
    skyLoadMain();
    loadRail();
  }
  function goLightsAt(id) {
    navTo(function () { goTab('lights'); }, 'fwd');
    if (id) setTimeout(function () { var t = $(id); if (t && !t.hidden) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 450);
  }
  // Page changes move like iOS: forward pushes the new page in from the right while the old one slides
  // a little left and dims; back does the reverse. Uses the View Transitions API (iOS 18+), with a simple
  // slide-in of the new page elsewhere, and no motion when Reduce Motion is on.
  function navTo(change, dir) {
    var root = document.documentElement;
    function done() { root.removeAttribute('data-nav'); }
    if (document.hidden || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) { change(); return; }
    root.setAttribute('data-nav', dir);
    if (document.startViewTransition) {
      var t = document.startViewTransition(change);
      t.finished.then(done, done);
      return;
    }
    change();
    var v = document.querySelector('.view.active');
    if (!v) { done(); return; }
    v.classList.remove('nav-in');
    void v.offsetWidth;
    v.classList.add('nav-in');
    setTimeout(function () { v.classList.remove('nav-in'); done(); }, 420);
  }
  // The bottom pill of a card: a small icon and a live value
  function valuePill(icon, text) {
    var p = el('div', 'mn-pill');
    p.innerHTML = '<svg viewBox="0 0 24 24">' + ICO[icon] + '</svg>';
    p.appendChild(el('span', '', text));
    return p;
  }
  // Wide power toggle: orange with the knob on the right when on, grey with the knob on the left when off
  function powerToggle(on, disabled, label, handler) {
    var b = el('button', 'mn-tg');
    b.type = 'button';
    b.setAttribute('role', 'switch');
    b.setAttribute('aria-checked', on ? 'true' : 'false');
    b.setAttribute('aria-label', label);
    b.disabled = !!disabled;
    b.innerHTML = '<i><svg viewBox="0 0 24 24">' + ICO.power + '</svg></i>';
    b.addEventListener('click', handler);
    return b;
  }
  // A card: icon top left, a toggle (or a chevron) top right, title and subtitle, a value pill at the bottom.
  // The whole card is one button underneath; the toggle sits above it, so the two never nest.
  function mainCard(o) {
    var c = el('div', 'mn-card');
    var hit = el('button', 'mn-hit');
    hit.type = 'button';
    hit.setAttribute('aria-label', o.title + ', ' + o.sub + (o.pill ? ', ' + o.pill : ''));
    hit.addEventListener('click', o.onTap);
    c.appendChild(hit);
    var top = el('div', 'mn-ctop');
    top.appendChild(ico(o.icon));
    if (o.toggle) top.appendChild(o.toggle);
    else { var chev = el('span', 'mn-chev'); chev.innerHTML = '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>'; top.appendChild(chev); }
    c.appendChild(top);
    var t = el('div', 'mn-ct');
    t.appendChild(el('b', '', o.title));
    var s = el('small', '', o.sub);
    if (o.dot) { var d = el('i', 'mn-dot'); d.style.setProperty('--dc', o.dot); s.insertBefore(d, s.firstChild); }
    t.appendChild(s);
    c.appendChild(t);
    c.appendChild(valuePill(o.pillIcon, o.pill));
    return c;
  }
  function lightValue(l) {
    return (l.canDim && l.brightness != null ? l.brightness + '%' : 'On') + (l.mode === 'color' ? ' · Color' : l.canTemp && l.temp ? ' · ' + l.temp + 'K' : '');
  }
  function renderMain() {
    if (!$('view-main').classList.contains('active')) return;
    $('mnHi').textContent = greeting() + ', ' + OWNER;
    $('mnDate').textContent = new Date().toLocaleDateString('en-US', { timeZone: 'America/Tijuana', weekday: 'long', month: 'long', day: 'numeric' });
    var g = $('mnGrid');
    g.textContent = '';
    var n = lights.length;
    var avail = lights.filter(function (l) { return l.available; });
    var on = avail.filter(function (l) { return l.on; });
    var waiting = getPin() ? 'Loading…' : 'Tap to sign in';
    // 1. Room: the lights, with a power toggle for all of them
    var roomSub = !n ? waiting : n + (n === 1 ? ' Device' : ' Devices') + ' · ' + (!avail.length ? 'Offline' : on.length ? (n === 1 ? 'On' : on.length + ' on') : 'Off');
    var dot = on.length ? css(on[0].mode === 'color' && on[0].color ? on[0].color : glowTone(on[0].canTemp ? (on[0].temp || 3000) : 2700)) : null;
    var roomPill = !n ? '—' : !avail.length ? 'Offline' : !on.length ? 'Off' : lightValue(on[0]) + (on.length > 1 ? ' +' + (on.length - 1) : '');
    g.appendChild(mainCard({ icon: 'sofa', title: 'Room', sub: roomSub, dot: dot, pillIcon: 'sun', pill: roomPill,
      toggle: powerToggle(on.length > 0, n > 0 && !avail.length, 'All lights', toggleAllFromHome),
      onTap: function () { goLightsAt(null); } }));
    // 2. Automations: routines and the daily schedule
    var list = autoList();
    var nAct = autoCount();
    var autoSub = !n && !routinesReady() ? waiting : list.length ? 'Next at ' + hmTiny(list[0].hm) : 'Routines & schedule';
    g.appendChild(mainCard({ icon: 'clock', title: 'Automations', sub: autoSub, pillIcon: 'clock', pill: nAct ? nAct + ' active' : 'None active', onTap: function () { navTo(showAuto, 'fwd'); } }));
    // 3. Energy: opens Stats
    g.appendChild(mainCard({ icon: 'bolt', title: 'Energy', sub: n ? 'Last 30 days' : waiting, pillIcon: 'chart',
      pill: mainEnergy != null ? fmtKwh(mainEnergy) + ' kWh' : '—',
      onTap: function () { if (lights.length) navTo(openLightStats, 'fwd'); else goLightsAt(null); } }));
    // 4. Scenes: shows the one that is on
    var scene = on.length ? SCENES.filter(function (s) { return sceneOn(on[0], s); })[0] : null;
    g.appendChild(mainCard({ icon: 'spark', title: 'Scenes', sub: SCENES.length + ' scenes', pillIcon: scene ? 'check' : 'spark', pill: scene ? scene.n : 'None on',
      onTap: function () { goLightsAt('lvScenesLbl'); } }));
    // 5. Live strip: planes overhead, next launch, next Space Station pass
    g.appendChild(skyStrip());
    // 6. Pilot weather (full width)
    g.appendChild(wxCard());
    // 7. Shift Board, the shift tool for the coffee shop lead (/shift)
    g.appendChild(shiftBar());
    paintRail();
    fitMain();
  }
  // Railway usage (Luis asked: an icon that tells him his Railway usage): a small pill at the top right of the main page, in the
  // HOME label's row so the page keeps its height. It shows this billing period's spend (yellow from 60% of the included $5,
  // red from 90%, like the Stats tile); a tap opens a small card with the details. Data: /api/server (railway.js), loaded on
  // start and again every 5 minutes while the main page is open (loadRail).
  var railAt = 0;
  function railPct(r) { return r.included ? r.used / r.included * 100 : 0; }
  function railTone(r) { var p = railPct(r); return p >= 90 ? 'hot' : p >= 60 ? 'warm' : ''; }
  function paintRail() {
    var b = $('mnRail'), r = lastServer && lastServer.railway;
    if (!b) return;
    if (!r || typeof r.used !== 'number') { b.hidden = true; return; }
    b.hidden = false;
    b.className = 'mn-rail' + (railTone(r) ? ' ' + railTone(r) : '');
    b.setAttribute('aria-label', 'Railway usage: ' + money(r.used) + ' of $' + r.included + (r.source === 'railway' ? ' this period' : ', estimated'));
    var p = el('span', 'rp');
    p.appendChild(uiIcon('gauge'));
    p.appendChild(el('b', '', (r.source === 'railway' ? '' : '~') + money(r.used)));
    b.replaceChildren(p);
  }
  function loadRail() {
    if (!getPin() || (faceOn() && !memPin) || Date.now() - railAt < 5 * 60 * 1000) return;
    railAt = Date.now();
    loadServer();
  }
  function closeRail() { ['railScrim', 'railPop'].forEach(function (id) { var e = $(id); if (e) e.remove(); }); }
  function openRail() {
    var r = lastServer && lastServer.railway;
    if (!r) return;
    closeRail();
    var day = function (t) { return new Date(t).toLocaleDateString('en-US', { timeZone: 'America/Tijuana', month: 'short', day: 'numeric' }); };
    var scr = el('div', 'rail-scrim'); scr.id = 'railScrim';
    var card = el('div', 'rail-pop' + (railTone(r) ? ' ' + railTone(r) : '')); card.id = 'railPop';
    card.setAttribute('role', 'dialog'); card.setAttribute('aria-label', 'Railway usage');
    card.appendChild(el('h3', '', 'Railway'));
    var big = el('div', 'big', money(r.used) + ' ');
    big.appendChild(el('small', '', r.source === 'railway' ? 'of $' + r.included + ' included' : 'estimated so far'));
    card.appendChild(big);
    var bar = el('div', 'bar'), fill = el('i');
    fill.style.width = Math.max(2, Math.min(100, railPct(r))) + '%';
    bar.appendChild(fill); card.appendChild(bar);
    var lines = [];
    if (r.source === 'railway') {
      if (r.projected != null) lines.push('On pace for about ' + money(r.projected) + (r.projected > r.included ? ': the part over $' + r.included + ' costs extra.' : ' by the end of the period.'));
      if (r.periodEnd) lines.push('Period ends ' + day(r.periodEnd) + (r.daysLeft != null ? ' \u00b7 ' + r.daysLeft + (r.daysLeft === 1 ? ' day' : ' days') + ' left' : ''));
      if (r.error) lines.push('Last refresh failed: ' + r.error);
    } else {
      lines.push('From this server\u2019s own CPU and memory, so the real number is higher.');
      lines.push(r.hasToken ? 'Railway didn\u2019t answer: ' + (r.error || 'unknown error') : 'For the exact number, add RAILWAY_API_TOKEN in Railway Variables.');
    }
    lines.forEach(function (x) { card.appendChild(el('p', '', x)); });
    var at = $('mnRail').getBoundingClientRect();
    card.style.top = Math.round(at.bottom + 2) + 'px';
    scr.addEventListener('click', closeRail);
    card.addEventListener('click', closeRail);
    document.body.appendChild(scr);
    document.body.appendChild(card);
  }
  $('mnRail').addEventListener('click', openRail);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeRail(); });
  // The main page is one screen with no scroll (Luis: like an app). When its cards are taller than the screen (a shorter
  // iPhone, Safari's toolbars, longer values), drop the least useful lines one step at a time until it fits: the date,
  // the sky tiles' third line, the big cards' grey line, then tighter gaps and cards (CSS: #view-main.fit1 to .fit5 in app.css).
  function fitMain() {
    var v = $('view-main');
    if (!v || !v.clientHeight) return; // not on screen: fitted when it is shown
    for (var i = 1; i <= 5; i++) v.classList.remove('fit' + i);
    for (var n = 1; n <= 5 && v.scrollHeight > v.clientHeight + 1; n++) v.classList.add('fit' + n);
  }
  // Main page: a slim bar at the bottom that opens Shift Board. It hands this app's sign-in (PIN or Face ID
  // session) to Shift Board for this visit only (sessionStorage, same tab), so there is no second login.
  // Once the shift lead has sent a request, a pill on the right (its own button, above the bar's) opens the
  // Requests page, with the number still waiting.
  function shiftBar() {
    var c = el('div', 'mn-card mn-wide mn-shift');
    var hit = el('button', 'mn-hit');
    hit.type = 'button';
    hit.setAttribute('aria-label', 'Open Shift Board');
    hit.addEventListener('click', function () {
      try { sessionStorage.setItem('shift-pass', getPin() || ''); sessionStorage.setItem('shift-from', 'home'); } catch (e) {}
      location.href = '/shift';
    });
    c.appendChild(hit);
    c.appendChild(ico('board'));
    var n = reqOpen();
    var t = el('span', 'mn-ct');
    t.appendChild(el('b', '', 'Shift Board'));
    t.appendChild(el('small', '', n ? n + (n === 1 ? ' request waiting' : ' requests waiting') : 'Rotations, lunches & team'));
    c.appendChild(t);
    if (reqs && reqs.length) {
      var q = el('button', 'sb-req' + (n ? ' hot' : ''));
      q.type = 'button';
      q.setAttribute('aria-label', n ? 'Requests from Shift Board, ' + n + ' waiting' : 'Requests from Shift Board, all done');
      q.innerHTML = '<svg viewBox="0 0 24 24">' + ICO.inbox + '</svg>';
      q.appendChild(el('span', '', n ? 'Requests \u00b7 ' + n : 'Requests')); // labeled, thumb-size (Luis asked: the small pill was hard to find)
      q.addEventListener('click', function () { navTo(showRequests, 'fwd'); });
      c.appendChild(q);
      c.classList.add('has-req');
    } else {
      var chev = el('span', 'mn-chev'); chev.innerHTML = '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>'; c.appendChild(chev);
    }
    if (reqs === null && !reqsAt && getPin()) loadRequests();
    return c;
  }

  /* ---------- Requests from Shift Board: fix requests and questions the shift lead sends (Shift Board's "Ask Luis"),
     read here and marked done. /api/requests is behind this app's PIN; the Shift Board code cannot open it. ---------- */
  var reqs = null, reqsAt = 0, reqAll = false;
  function reqOpen() { return reqs ? reqs.filter(function (x) { return !x.done; }).length : 0; }
  function reqWhen(iso) { return new Date(iso).toLocaleString('en-US', { timeZone: 'America/Tijuana', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); }
  async function loadRequests(force) {
    if (!getPin() || (!force && reqsAt && Date.now() - reqsAt < 20000)) return;
    reqsAt = Date.now();
    var r = await api('/api/requests', { quiet: true });
    if (r.status === 200 && r.data && Array.isArray(r.data.items)) { reqs = r.data.items; renderMain(); renderRequests(); }
  }
  function showRequests() {
    homeView('view-requests');
    reqAll = false;
    renderRequests();
    loadRequests(true);
  }
  function reqRow(x) {
    var row = el('div', 'rq-row' + (x.done ? ' done' : ''));
    row.appendChild(el('p', 'rq-t', x.text));
    var meta = el('div', 'rq-meta');
    var info = el('small', '', reqWhen(x.at) + (x.where ? ' \u00b7 from ' + x.where : '') + (x.done ? ' \u00b7 done ' + reqWhen(x.done) : ''));
    meta.appendChild(info);
    var b = el('button', 'rq-btn', x.done ? 'Undo' : 'Mark done');
    b.type = 'button';
    b.setAttribute('aria-label', (x.done ? 'Put back on the list: ' : 'Mark done: ') + x.text.slice(0, 60));
    b.addEventListener('click', function () { markRequest(x.id, !x.done); });
    meta.appendChild(b);
    // Delete (Luis asked): the first tap asks ("Delete?", red, for 4 s), the second takes it off the list for good
    var del = el('button', 'rq-del', 'Delete');
    del.type = 'button';
    del.setAttribute('aria-label', 'Delete: ' + x.text.slice(0, 60));
    var armed = null;
    del.addEventListener('click', function () {
      if (armed) { clearTimeout(armed); armed = null; deleteRequest(x.id); return; }
      del.classList.add('arm'); del.textContent = 'Delete?'; del.setAttribute('aria-label', 'Tap again to delete: ' + x.text.slice(0, 60));
      armed = setTimeout(function () { armed = null; del.classList.remove('arm'); del.textContent = 'Delete'; del.setAttribute('aria-label', 'Delete: ' + x.text.slice(0, 60)); }, 4000);
    });
    meta.appendChild(del);
    row.appendChild(meta);
    return row;
  }
  function renderRequests() {
    if (!$('view-requests').classList.contains('active')) return;
    var body = $('rqBody');
    body.textContent = '';
    if (!reqs) { $('rqSub').textContent = 'Fixes and questions sent from Shift Board'; body.appendChild(el('p', 'au-empty', getPin() ? 'Loading\u2026' : 'Sign in to see the requests.')); return; }
    var open = reqs.filter(function (x) { return !x.done; });
    var done = reqs.filter(function (x) { return x.done; }).sort(function (a, b) { return a.done < b.done ? 1 : -1; });
    $('rqSub').textContent = open.length ? open.length + (open.length === 1 ? ' waiting' : ' waiting, newest first') : reqs.length ? 'All done' : 'Fixes and questions sent from Shift Board';
    body.appendChild(el('p', 'au-lbl', 'Waiting'));
    var box = el('div', 'au-box au-list');
    if (!open.length) box.appendChild(el('p', 'au-empty', reqs.length ? 'Nothing waiting. New ones show up here and on the Shift Board bar.' : 'Nothing yet. When the shift lead sends a fix request or a question from Shift Board, it shows up here.'));
    open.forEach(function (x) { box.appendChild(reqRow(x)); });
    body.appendChild(box);
    if (!done.length) return;
    body.appendChild(el('p', 'au-lbl', 'Done'));
    var dbox = el('div', 'au-box au-list');
    (reqAll ? done : done.slice(0, 10)).forEach(function (x) { dbox.appendChild(reqRow(x)); });
    if (!reqAll && done.length > 10) {
      var more = el('button', 'rq-more', 'Show all ' + done.length);
      more.type = 'button';
      more.addEventListener('click', function () { reqAll = true; renderRequests(); });
      dbox.appendChild(more);
    }
    body.appendChild(dbox);
  }
  async function markRequest(id, done) {
    var x = (reqs || []).filter(function (r) { return r.id === id; })[0];
    if (!x) return;
    var was = x.done;
    x.done = done ? new Date().toISOString() : null;
    renderRequests(); renderMain();
    var r = await api('/api/requests', { method: 'POST', body: { id: id, done: done } });
    if (r.status === 200 && r.data && r.data.item) { x.done = r.data.item.done; say(done ? 'Marked done' : 'Back on the list'); }
    else { x.done = was; say(r.data.error || 'Could not save that'); }
    renderRequests(); renderMain();
  }
  async function deleteRequest(id) {
    var i = (reqs || []).findIndex(function (r) { return r.id === id; });
    if (i < 0) return;
    var x = reqs.splice(i, 1)[0];
    renderRequests(); renderMain();
    var r = await api('/api/requests', { method: 'POST', body: { id: id, delete: true } });
    if (r.status === 200 || r.status === 404) say('Deleted'); // 404: already gone
    else { reqs.splice(Math.min(i, reqs.length), 0, x); say((r.data && r.data.error) || 'Could not delete that'); }
    renderRequests(); renderMain();
  }
  $('rqBack').addEventListener('click', function () { navTo(showMain, 'back'); });
  async function loadMainEnergy() {
    if (!lights.length || Date.now() - mainEnergyAt < 60000) return;
    mainEnergyAt = Date.now();
    var total = 0;
    for (var i = 0; i < lights.length; i++) {
      var r = await api('/api/lightstats?id=' + encodeURIComponent(lights[i].id) + '&days=30', { quiet: true });
      if (r.status !== 200 || !r.data || !Array.isArray(r.data.days) || !r.data.assume) { mainEnergyAt = 0; return; }
      total += lsEnergy(r.data).total;
    }
    mainEnergy = total;
    renderMain();
  }
  $('lvHomeBtn').addEventListener('click', function () { navTo(showMain, 'back'); });

  /* ---------- Automations page: four routines (run on the server), what runs next, and the daily light schedule ---------- */
  var routines = {}, routineBusy = {};
  var ROUTINE_ORDER = ['home', 'leave', 'morning', 'night'];
  var ROUTINE_UI = {
    home: { name: 'Coming Home', icon: 'home', sub: 'Warm light at 70%' },
    leave: { name: 'Leave Home', icon: 'leave', sub: 'Turns all lights off' },
    morning: { name: 'Good Morning', icon: 'sun', sub: 'Bright cool light, 100%', at: '07:00' },
    night: { name: 'Good Night', icon: 'moon', sub: 'Dim warm glow, 10%', at: '22:30' }
  };
  function routinesReady() { return Object.keys(routines).length > 0; }
  function routineOf(key) {
    var ui = ROUTINE_UI[key];
    return routines[key] || { name: ui.name, timed: !!ui.at, enabled: false, at: ui.at };
  }
  function pacificMin() {
    var p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Tijuana', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date());
    var g = function (t) { return Number((p.filter(function (x) { return x.type === t; })[0] || {}).value || 0); };
    return g('hour') * 60 + g('minute');
  }
  function hmMin(hm) { var p = String(hm || '0:0').split(':'); return Number(p[0]) * 60 + Number(p[1]); }
  // Everything that runs by itself, soonest first
  function autoList() {
    var out = [];
    ROUTINE_ORDER.forEach(function (k) {
      var r = routines[k];
      if (r && r.timed && r.enabled) out.push({ name: r.name, what: 'Routine · every day', icon: ROUTINE_UI[k].icon, hm: r.at });
    });
    lights.forEach(function (l) {
      var s = schedules[l.id];
      if (!s || !s.enabled) return;
      out.push({ name: l.name + ' on', what: 'Schedule · every day', icon: 'bulb', hm: s.from });
      out.push({ name: l.name + ' off', what: 'Schedule · every day', icon: 'power', hm: s.to });
    });
    var now = pacificMin();
    out.forEach(function (a) { a.wait = (hmMin(a.hm) - now + 1440) % 1440; });
    return out.sort(function (a, b) { return a.wait - b.wait; });
  }
  function autoCount() {
    return ROUTINE_ORDER.filter(function (k) { return routines[k] && routines[k].timed && routines[k].enabled; }).length +
      lights.filter(function (l) { return schedules[l.id] && schedules[l.id].enabled; }).length;
  }
  async function loadRoutines() {
    var r = await api('/api/routines', { quiet: true });
    if (r.status === 200 && r.data && r.data.routines) routines = r.data.routines;
  }
  function showAuto() {
    homeView('view-auto');
    renderAuto();
    if (getPin()) { skyLoad('fx', 0, true); loadSpotifyNow(); }
    if (getPin() && !lights.length) loadLights({ silent: true });
    else if (getPin()) loadRoutines().then(function () { renderAuto(); renderMain(); });
  }
  async function saveRoutine(key, patch) {
    var cur = routines[key];
    if (!cur) return;
    routines[key] = Object.assign({}, cur, patch);
    renderAuto(); renderMain();
    var r = await api('/api/routines/' + key, { method: 'POST', body: patch });
    if (r.status === 200 && r.data.routine) {
      routines[key] = r.data.routine;
      var nx = routines[key];
      say(nx.name, nx.enabled ? 'Every day at ' + fmt12(nx.at) : 'Off');
    } else {
      routines[key] = cur;
      say(r.data.error || 'Could not save the routine');
    }
    renderAuto(); renderMain();
  }
  async function runRoutine(key) {
    if (routineBusy[key]) return;
    if (!getPin()) { goLightsAt(null); return; }
    var name = routineOf(key).name;
    routineBusy[key] = true;
    renderAuto();
    var r = await api('/api/routines/' + key + '/run', { method: 'POST' });
    routineBusy[key] = false;
    if (r.status === 200 && r.data.routine) {
      routines[key] = r.data.routine;
      say(name, 'Done');
      loadLights({ silent: true });
    } else say(r.data.error || 'Could not run ' + name);
    renderAuto();
  }
  function renderAuto() {
    if (!$('view-auto').classList.contains('active')) return;
    var ready = routinesReady();
    // Routine cards: tap a card to run it now; Good Morning and Good Night also have a daily switch and time
    var g = $('auGrid');
    g.textContent = '';
    ROUTINE_ORDER.forEach(function (key) {
      var r = routineOf(key), ui = ROUTINE_UI[key], busy = !!routineBusy[key];
      var c = el('div', 'mn-card au-card' + (r.timed && !r.enabled ? ' off' : '') + (busy ? ' busy' : ''));
      var hit = el('button', 'mn-hit');
      hit.type = 'button';
      hit.setAttribute('aria-label', 'Run ' + r.name + ' now');
      hit.addEventListener('click', function () { runRoutine(key); });
      c.appendChild(hit);
      var top = el('div', 'mn-ctop');
      top.appendChild(ico(ui.icon));
      if (r.timed) {
        var sw = el('button', 'lv-switch');
        sw.type = 'button';
        sw.setAttribute('role', 'switch');
        sw.setAttribute('aria-checked', r.enabled ? 'true' : 'false');
        sw.setAttribute('aria-label', r.name + ' every day');
        sw.disabled = !ready;
        sw.addEventListener('click', function () { saveRoutine(key, { enabled: !r.enabled }); });
        top.appendChild(sw);
      }
      c.appendChild(top);
      var t = el('div', 'mn-ct');
      t.appendChild(el('b', '', r.name));
      t.appendChild(el('small', '', ui.sub));
      c.appendChild(t);
      if (r.timed && !busy) {
        var pill = el('label', 'mn-pill au-time');
        pill.innerHTML = '<svg viewBox="0 0 24 24">' + ICO.clock + '</svg>';
        var inp = document.createElement('input');
        inp.type = 'time';
        inp.value = r.at;
        inp.disabled = !ready;
        inp.setAttribute('aria-label', r.name + ' time');
        inp.addEventListener('change', function () { var v = inp.value.slice(0, 5); if (v && v !== r.at) saveRoutine(key, { at: v }); });
        pill.appendChild(inp);
        c.appendChild(pill);
      } else c.appendChild(valuePill('play', busy ? 'Running…' : 'Tap to run'));
      g.appendChild(c);
    });

    renderFx();
    // Coming up: what runs by itself, soonest first
    var box = $('auActive');
    box.textContent = '';
    var list = autoList();
    if (!list.length) {
      box.appendChild(el('p', 'au-empty', !ready && !lights.length ? (getPin() ? 'Loading…' : 'Sign in to see your automations.')
        : 'Nothing runs by itself yet. Turn on Good Morning, Good Night or the light schedule below.'));
    }
    list.forEach(function (a) {
      var row = el('div', 'au-row');
      row.appendChild(ico(a.icon));
      var t = el('div', 'au-rt');
      t.appendChild(el('b', '', a.name));
      t.appendChild(el('small', '', a.what));
      row.appendChild(t);
      var w = el('div', 'au-rw');
      w.appendChild(el('b', '', fmt12(a.hm)));
      w.appendChild(el('small', '', a.wait ? 'in ' + inDur(a.wait) : 'now'));
      row.appendChild(w);
      box.appendChild(row);
    });

    // The daily on/off schedule, one card per light
    var sc = $('auSched');
    sc.textContent = '';
    if (!lights.length) {
      var e = el('button', 'au-box au-empty au-signin', getPin() ? 'Loading lights…' : 'Sign in to see your lights');
      e.type = 'button';
      e.addEventListener('click', function () { goLightsAt(null); });
      sc.appendChild(e);
    }
    lights.forEach(function (l) {
      var b = el('section', 'au-box au-sched');
      sc.appendChild(b);
      buildSchedule(l, b);
    });
  }
  $('auBack').addEventListener('click', function () { navTo(showMain, 'back'); });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) return;
    renderMain(); renderAuto(); renderWx(); renderPlanes(); renderLaunch(); renderIss();
    if ($('view-main').classList.contains('active')) { loadMainEnergy(); skyLoadMain(); loadRequests(); }
    if ($('view-requests').classList.contains('active')) loadRequests(true);
    if ($('view-auto').classList.contains('active') && getPin()) { skyLoad('fx', 0, true); loadSpotifyNow(); } // back from the Spotify sign-in
    if (($('view-main').classList.contains('active') || $('view-wx').classList.contains('active')) && Date.now() - lastWxAt > 5 * 60 * 1000) loadWeather(false);
  });

  /* ---------- Pilot weather: a wide card on the main page and a full page (#view-wx) ----------
     Data comes from /api/weather (NOAA Aviation Weather Center METAR/TAF, already decoded on the server).
     Always aviation units: °C, knots, statute miles, inHg (hPa too), feet. Times in Pacific, with Zulu. */
  var STATION_KEY = 'wx-station';
  // Short names, runway headings (magnetic, tens of degrees) and magnetic variation (degrees east) for the default airports
  var AIRPORTS = {
    MMML: { name: 'Mexicali Intl', rwy: [10, 28], magVar: 10 },
    KCXL: { name: 'Calexico Intl', rwy: [8, 26], magVar: 10 },
    KIPL: { name: 'Imperial County', rwy: [14, 32, 8, 26], magVar: 10 },
    KNYL: { name: 'Yuma Intl', rwy: [3, 21, 8, 26, 17, 35], magVar: 10 },
    KSAN: { name: 'San Diego Intl', rwy: [9, 27], magVar: 11 }
  };
  var CAT_INFO = { VFR: 'Visual flight rules', MVFR: 'Marginal VFR', IFR: 'Instrument flight rules', LIFR: 'Low IFR' };
  function wxStations() {
    var d = lastWeather;
    if (!d || !d.aviation) return [];
    return d.aviation.concat(d.aviationSpare || []);
  }
  // The airport Luis picked on the page; if it has no report, the first one that does
  function pickStation(strict) {
    var list = wxStations();
    var want = null;
    try { want = localStorage.getItem(STATION_KEY); } catch (e) {}
    var a = list.filter(function (x) { return x.id === want; })[0];
    if (strict) return a || list[0] || null;
    if (a && !a.missing) return a;
    return list.filter(function (x) { return !x.missing && !x.old; })[0] || list.filter(function (x) { return !x.missing; })[0] || list[0] || null;
  }
  function apName(a) { return (AIRPORTS[a.id] && AIRPORTS[a.id].name) || (a.name ? String(a.name).split(',')[0] : a.id); }
  function ft(n) { return Math.round(n).toLocaleString('en-US'); }
  function fmtVis(v) {
    if (v == null) return '–';
    if (v >= 10) return '10+ SM';
    var whole = Math.floor(v), frac = Math.round((v - whole) * 4) / 4;
    var f = { 0.25: '1/4', 0.5: '1/2', 0.75: '3/4' }[frac] || '';
    if (frac === 1) { whole++; f = ''; }
    return (whole ? whole + (f ? ' ' : '') : '') + (f || (whole ? '' : '0')) + ' SM';
  }
  function ceilingOf(a) {
    var c = null;
    (a.clouds || []).forEach(function (x) {
      if ((x.cover === 'BKN' || x.cover === 'OVC' || x.cover === 'OVX' || x.cover === 'VV') && x.baseFt != null && (!c || x.baseFt < c.baseFt)) c = x;
    });
    return c;
  }
  function coverName(c) { return c === 'OVX' ? 'VV' : c; }
  function fmtCeiling(a) { var c = ceilingOf(a); return c ? coverName(c.cover) + ' ' + ft(c.baseFt) : 'None'; }
  function fmtClouds(a) {
    var l = (a.clouds || []).filter(function (x) { return x.cover && ['CLR', 'SKC', 'CAVOK', 'NCD', 'NSC'].indexOf(x.cover) < 0; });
    return l.length ? l.map(function (x) { return coverName(x.cover) + (x.baseFt != null ? ' ' + ft(x.baseFt) : ''); }).join(' · ') : 'Clear';
  }
  function fmtWind(a, short) {
    if (a.windKt == null) return '–';
    if (a.windKt === 0 && !a.gustKt) return 'Calm';
    var dir = a.windVar || a.windDir == null ? 'VRB' : String(Math.round(a.windDir)).padStart(3, '0') + '°';
    return dir + ' ' + a.windKt + (a.gustKt ? 'G' + a.gustKt : '') + (short ? '' : ' kt');
  }
  function inHg(hpa) { return (hpa * 0.0295300).toFixed(2); }
  function fmtTemp(c) { return c == null ? '–' : Math.round(c) + '°'; }
  function zulu(ms) { var d = new Date(ms); return pad2(d.getUTCHours()) + pad2(d.getUTCMinutes()) + 'Z'; }
  function pacTime(ms) { return new Date(ms).toLocaleTimeString('en-US', { timeZone: 'America/Tijuana', hour: 'numeric', minute: '2-digit' }); }
  // Present weather codes in plain words, e.g. "-RA BR" -> "Light rain, mist"
  var WX_WORDS = { MI: 'shallow', BC: 'patches of', PR: 'partial', DR: 'low drifting', BL: 'blowing', SH: 'showers of', TS: 'thunderstorm', FZ: 'freezing',
    DZ: 'drizzle', RA: 'rain', SN: 'snow', SG: 'snow grains', IC: 'ice crystals', PL: 'ice pellets', GR: 'hail', GS: 'small hail', UP: 'unknown precipitation',
    BR: 'mist', FG: 'fog', FU: 'smoke', VA: 'volcanic ash', DU: 'dust', SA: 'sand', HZ: 'haze', PY: 'spray',
    PO: 'dust whirls', SQ: 'squalls', FC: 'funnel cloud', SS: 'sandstorm', DS: 'duststorm' };
  function decodeWx(s) {
    if (!s) return '';
    return String(s).split(/\s+/).map(function (g) {
      var out = [], m = g.match(/^([+-]?)(VC)?(.*)$/);
      if (m[1] === '-') out.push('light'); else if (m[1] === '+') out.push('heavy');
      var rest = m[3], words = [];
      while (rest.length >= 2) { words.push(WX_WORDS[rest.slice(0, 2)] || rest.slice(0, 2)); rest = rest.slice(2); }
      if (words[0] === 'thunderstorm' && words.length > 1) words.splice(1, 0, 'with');
      out = out.concat(words);
      if (m[2]) out.push(words.length ? 'nearby' : 'in the vicinity');
      var t = out.join(' ').replace('showers of ', '') + (/SH/.test(g) ? ' showers' : '');
      return t.charAt(0).toUpperCase() + t.slice(1);
    }).join(', ');
  }
  // Headwind and crosswind on each runway end, best (most headwind) first
  function rwyWinds(a) {
    var ap = AIRPORTS[a.id];
    if (!ap || a.missing || a.windKt == null) return null;
    if (a.windKt < 3 && !a.gustKt) return { calm: true };
    if (a.windVar || a.windDir == null) return { variable: true };
    var mag = a.windDir - ap.magVar;
    var ends = ap.rwy.map(function (r) {
      var diff = (mag - r * 10) * Math.PI / 180;
      return { rwy: pad2(r), head: a.windKt * Math.cos(diff), cross: a.windKt * Math.sin(diff), gust: a.gustKt ? Math.abs(a.gustKt * Math.sin(diff)) : null };
    });
    ends.sort(function (x, y) { return y.head - x.head; });
    return { ends: ends };
  }
  function catBadge(cat, big) {
    var b = el('span', 'wx-badge fc-' + (cat || 'NA') + (big ? ' big' : ''), cat || 'N/A');
    return b;
  }
  function wxStat(box, label, value, cls) {
    var s = el('div', 'wxc-s' + (cls ? ' ' + cls : ''));
    s.appendChild(el('small', '', label));
    s.appendChild(el('b', '', value));
    box.appendChild(s);
  }

  // Main page: the wide Pilot weather card
  function wxCard() {
    var a = pickStation();
    var c = el('div', 'mn-card mn-wide wxc');
    var hit = el('button', 'mn-hit');
    hit.type = 'button';
    hit.addEventListener('click', function () { navTo(showWx, 'fwd'); });
    c.appendChild(hit);
    var top = el('div', 'wxc-top');
    top.appendChild(ico('plane'));
    var t = el('div', 'mn-ct');
    t.appendChild(el('b', '', 'Pilot weather'));
    var sub = !getPin() ? 'Tap to sign in' : !lastWeather ? 'Loading…' : !a ? 'No airport reports right now'
      : a.id + ' · ' + (a.missing ? 'no recent report' : (a.obsTime ? ago(new Date(a.obsTime).toISOString()) : '') + (a.old ? ' · old' : ''));
    t.appendChild(el('small', '', sub));
    top.appendChild(t);
    if (a && !a.missing) top.appendChild(catBadge(a.cat));
    else { var chev = el('span', 'mn-chev'); chev.innerHTML = '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>'; top.appendChild(chev); }
    c.appendChild(top);
    hit.setAttribute('aria-label', 'Pilot weather, ' + sub + (a && !a.missing ? ', ' + a.cat : ''));
    if (a && !a.missing) {
      var g = el('div', 'wxc-grid');
      wxStat(g, 'Wind · kt', fmtWind(a, true));
      wxStat(g, 'Visibility', fmtVis(a.visSm));
      wxStat(g, 'Ceiling', fmtCeiling(a)); // the three that set the flight category; the rest is on the page
      c.appendChild(g);
    }
    return c;
  }

  // Full page
  function showWx() {
    homeView('view-wx');
    renderWx();
    if (getPin() && Date.now() - lastWxAt > 5 * 60 * 1000) loadWeather(false);
  }
  function wxTile(box, label, value, sub, opts) {
    opts = opts || {};
    var t = el('div', 'au-box wxp-t' + (opts.cls ? ' ' + opts.cls : ''));
    var h = el('div', 'wxp-tl');
    h.appendChild(el('small', '', label));
    if (opts.arrow != null) {
      var ar = el('span', 'wxp-arrow');
      ar.innerHTML = '<svg viewBox="0 0 24 24" style="transform:rotate(' + Math.round(opts.arrow + 180) + 'deg)"><path d="M12 4v16M6.5 9.5 12 4l5.5 5.5"/></svg>';
      ar.setAttribute('aria-hidden', 'true');
      h.appendChild(ar);
    }
    t.appendChild(h);
    t.appendChild(el('b', '', value));
    if (sub) t.appendChild(el('span', opts.warn ? 'wxp-warn' : '', sub));
    box.appendChild(t);
    return t;
  }
  function tafLines(raw) {
    var parts = String(raw).replace(/\s+/g, ' ').trim().split(/ (?=FM\d{6}|BECMG |TEMPO |PROB\d{2} )/);
    var out = [];
    parts.forEach(function (p) {
      if (out.length && /^PROB\d{2}$/.test(out[out.length - 1].trim())) out[out.length - 1] += ' ' + p;
      else out.push(p);
    });
    return out.map(function (p, i) { return (i ? '  ' : '') + p; }).join('\n');
  }
  function renderWx() {
    if (!$('view-wx').classList.contains('active')) return;
    var d = lastWeather, list = wxStations();
    $('wxpSub').textContent = !getPin() ? 'Sign in to see the weather' : !d ? 'Loading…'
      : 'Nearby airports · updated ' + ago(new Date(d.fetchedAt).toISOString()) + (d.stale ? ' · offline copy' : '');
    var a = pickStation(true);
    // Airport chips, coloured by flight category
    var chips = $('wxpChips');
    chips.textContent = '';
    list.forEach(function (x) {
      var b = el('button', 'wxp-chip fc-' + (x.missing ? 'NA' : x.cat));
      b.type = 'button';
      b.setAttribute('aria-pressed', a && x.id === a.id ? 'true' : 'false');
      b.appendChild(el('i'));
      b.appendChild(document.createTextNode(x.id));
      b.addEventListener('click', function () {
        try { localStorage.setItem(STATION_KEY, x.id); } catch (e) {}
        renderWx(); renderMain();
      });
      chips.appendChild(b);
    });
    var body = $('wxpBody');
    body.textContent = '';
    if (!a) {
      body.appendChild(el('p', 'au-box au-empty', d ? 'Airport weather is unavailable' + (d.errors && d.errors.aviation ? ': ' + d.errors.aviation : '.') : getPin() ? 'Loading…' : 'Sign in on the Lights page first.'));
      return;
    }
    // Header: airport, flight category, when it was observed
    var hero = el('div', 'au-box wxp-hero');
    var row = el('div', 'wxp-id');
    var nm = el('div');
    nm.appendChild(el('b', '', a.id));
    nm.appendChild(el('small', '', apName(a)));
    row.appendChild(nm);
    if (!a.missing) row.appendChild(catBadge(a.cat, true));
    hero.appendChild(row);
    if (a.missing) hero.appendChild(el('p', 'wxp-obs', 'No recent METAR from this airport.'));
    else {
      hero.appendChild(el('p', 'wxp-obs', (CAT_INFO[a.cat] || '') + (a.obsTime ? ' · observed ' + pacTime(a.obsTime) + ' (' + zulu(a.obsTime) + ') · ' + ago(new Date(a.obsTime).toISOString()) : '')));
      if (a.old) hero.appendChild(el('p', 'wxp-obs wxp-warn', 'This report is more than 3 hours old.'));
    }
    body.appendChild(hero);

    if (!a.missing) {
      var g = el('div', 'wxp-grid');
      var windSub = a.windVar ? 'Variable direction' : a.gustKt ? 'Gusting ' + a.gustKt + ' kt' : a.windKt === 0 ? 'No wind' : 'Steady';
      wxTile(g, 'Wind · kt', fmtWind(a, true), windSub, { arrow: !a.windVar && a.windDir != null && a.windKt ? a.windDir : null, warn: a.gustKt && a.gustKt >= 20 });
      wxTile(g, 'Visibility', fmtVis(a.visSm), a.visSm != null && a.visSm < 3 ? 'Below VFR minimums in most airspace' : '', { warn: a.visSm != null && a.visSm < 3 });
      var ce = ceilingOf(a);
      wxTile(g, 'Ceiling', ce ? ft(ce.baseFt) + ' ft' : 'None', ce ? (ce.cover === 'BKN' ? 'Broken' : ce.cover === 'OVC' ? 'Overcast' : 'Sky obscured') : 'No broken or overcast layer');
      wxTile(g, 'Clouds', fmtClouds(a), fmtClouds(a) === 'Clear' ? 'No clouds reported' : 'Bases in feet above the field', { cls: 'wxp-small' });
      var spread = a.tempC != null && a.dewC != null ? Math.round(a.tempC - a.dewC) : null;
      wxTile(g, 'Temp / dewpoint', fmtTemp(a.tempC) + ' / ' + fmtTemp(a.dewC) + 'C',
        spread == null ? '' : 'Spread ' + spread + '°' + (spread <= 3 ? ' · fog or low clouds possible' : ''), { warn: spread != null && spread <= 3 });
      wxTile(g, 'Altimeter', a.altimHpa != null ? inHg(a.altimHpa) + ' inHg' : '–', a.altimHpa != null ? Math.round(a.altimHpa) + ' hPa' : '');
      if (a.alt) {
        var high = a.alt.densityAltFt - a.alt.elevFt > 2000;
        wxTile(g, 'Density altitude', ft(a.alt.densityAltFt) + ' ft', 'Pressure alt ' + ft(a.alt.pressureAltFt) + ' ft · field ' + ft(a.alt.elevFt) + ' ft' + (high ? ' · longer takeoff roll' : ''), { warn: high });
      }
      var wxText = decodeWx(a.wx);
      wxTile(g, 'Weather', wxText || 'None', a.wx ? a.wx : 'No precipitation or obscuration', { cls: 'wxp-small' });
      body.appendChild(g);

      // Runway winds
      var rw = rwyWinds(a);
      if (rw) {
        var rc = el('div', 'au-box wxp-rwy');
        rc.appendChild(el('div', 'wxp-h', 'Runway winds'));
        if (rw.calm) rc.appendChild(el('p', 'wxp-obs', 'Calm or light wind: any runway.'));
        else if (rw.variable) rc.appendChild(el('p', 'wxp-obs', 'Variable wind at ' + a.windKt + ' kt: check the windsock.'));
        else {
          rw.ends.forEach(function (e, i) {
            var r = el('div', 'wxp-rr' + (i === 0 ? ' best' : ''));
            r.appendChild(el('b', '', 'Rwy ' + e.rwy));
            var hw = Math.round(e.head), xw = Math.round(Math.abs(e.cross)), gx = e.gust ? Math.round(e.gust) : 0;
            var txt = el('span');
            txt.appendChild(el('strong', '', hw >= 0 ? hw + ' kt headwind' : -hw + ' kt tailwind'));
            txt.appendChild(el('small', '', xw + ' kt crosswind' + (xw ? (e.cross > 0 ? ' from the right' : ' from the left') : '') + (gx > xw ? ' · ' + gx + ' in gusts' : '')));
            r.appendChild(txt);
            if (i === 0) r.appendChild(el('em', '', 'Best'));
            rc.appendChild(r);
          });
          rc.appendChild(el('p', 'wxp-note', 'Approximate: METAR wind is true, runways are magnetic (variation ' + AIRPORTS[a.id].magVar + '° E applied).'));
        }
        body.appendChild(rc);
      }
    }

    // Sun: sunrise, sunset, civil twilight (night for logging), and when night landings count
    if (d && d.sun && d.sun.sunrise) {
      var sc = el('div', 'au-box wxp-sun');
      sc.appendChild(el('div', 'wxp-h', 'Sun · ' + (d.place || 'today')));
      var sg = el('div', 'wxc-grid');
      wxStat(sg, 'Sunrise', pacTime(d.sun.sunrise));
      wxStat(sg, 'Sunset', pacTime(d.sun.sunset));
      wxStat(sg, 'Civil dusk', d.sun.civilDusk ? pacTime(d.sun.civilDusk) : '–');
      sc.appendChild(sg);
      sc.appendChild(el('p', 'wxp-note', 'FAA: night flight time starts at civil dusk; night landings for currency count from 1 hour after sunset (' + pacTime(d.sun.sunset + 3600000) + ').'));
      body.appendChild(sc);
    }

    // TAF and raw METAR
    if (a.taf) {
      var tc = el('div', 'au-box');
      tc.appendChild(el('div', 'wxp-h', 'Forecast (TAF)'));
      tc.appendChild(el('pre', 'wxp-raw', tafLines(a.taf)));
      body.appendChild(tc);
    }
    if (a.raw) {
      var mc = el('div', 'au-box');
      mc.appendChild(el('div', 'wxp-h', 'METAR'));
      mc.appendChild(el('pre', 'wxp-raw', a.raw));
      body.appendChild(mc);
    }
  }
  $('wxpBack').addEventListener('click', function () { navTo(showMain, 'back'); });

  /* ---------- Sky: planes overhead, SpaceX launches, Space Station passes, and the light modes ----------
     A live strip of three tiles on the main page, each opening its own page (#view-planes, #view-launch,
     #view-iss). Data from /api/planes, /api/launches, /api/iss (worked out on the server, see sky.js);
     the light modes (launch glow, station alert, weather and music colors) from /api/fx. */
  var sky = { planes: null, launches: null, iss: null, fx: null, at: {} };
  var skyBusy = {};
  var spLogin = null; // { url, at }: a fresh Spotify sign-in link, so Connect is a real link tap
  function isView(id) { var v = $(id); return !!(v && v.classList.contains('active')); }
  function activeView() { var a = document.querySelector('.view.active'); return a ? a.id : ''; }
  async function skyLoad(kind, maxAge, force) {
    if (!getPin() || skyBusy[kind]) return;
    if (!force && sky.at[kind] && Date.now() - sky.at[kind] < maxAge) return;
    skyBusy[kind] = true;
    var r = await api('/api/' + kind, { quiet: true });
    skyBusy[kind] = false;
    if (r.status === 200 && r.data) { sky[kind] = r.data; sky.at[kind] = Date.now(); }
    else sky.at[kind] = Date.now() - maxAge + 15000; // try again in 15 s
    if (kind === 'fx') { renderFx(); renderLaunch(); renderIss(); return; }
    renderMain();
    if (kind === 'planes') renderPlanes();
    if (kind === 'launches') renderLaunch();
    if (kind === 'iss') renderIss();
  }
  function skyLoadMain() { skyLoad('planes', 30000); skyLoad('launches', 5 * 60e3); skyLoad('iss', 5 * 60e3); }

  // Small helpers
  var COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  var COMPASS_LONG = { N: 'north', NE: 'northeast', E: 'east', SE: 'southeast', S: 'south', SW: 'southwest', W: 'west', NW: 'northwest' };
  function compass(deg) { return COMPASS[Math.round(((deg % 360) + 360) % 360 / 45) % 8]; }
  function pacDay(ms) { return new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/Tijuana' }); }
  function dayWord(ms) {
    var d = pacDay(ms), now = Date.now();
    if (d === pacDay(now)) return 'Today';
    if (d === pacDay(now + 86400e3)) return 'Tomorrow';
    return new Date(ms).toLocaleDateString('en-US', { timeZone: 'America/Tijuana', weekday: 'short' });
  }
  function pacDate(ms) { return new Date(ms).toLocaleDateString('en-US', { timeZone: 'America/Tijuana', weekday: 'short', month: 'short', day: 'numeric' }); }
  function cdParts(ms) {
    var s = Math.max(0, Math.round(Math.abs(ms) / 1000));
    return { d: Math.floor(s / 86400), h: Math.floor(s % 86400 / 3600), m: Math.floor(s % 3600 / 60), s: s % 60 };
  }
  function cdShort(ms) {
    if (ms <= 0) return ms > -10 * 60e3 ? 'Liftoff' : '—';
    var p = cdParts(ms);
    return p.d ? p.d + 'd ' + p.h + 'h' : p.h + ':' + pad2(p.m) + ':' + pad2(p.s);
  }
  function inWords(ms) {
    var m = Math.round(ms / 60000);
    if (m <= 0) return 'now';
    if (m < 60) return 'in ' + m + ' min';
    if (m < 1440) return 'in ' + Math.floor(m / 60) + ' h ' + (m % 60) + ' min';
    return 'in ' + Math.floor(m / 1440) + ' d ' + Math.floor(m % 1440 / 60) + ' h';
  }
  function svgIcon(k, style) { return '<svg viewBox="0 0 24 24"' + (style ? ' style="' + style + '"' : '') + '>' + ICO[k] + '</svg>'; }
  function airborne(d) { return d && d.planes ? d.planes.filter(function (p) { return !p.ground; }) : []; }
  function flightName(p) { return (p.route && p.route.flight) || p.callsign || p.reg || p.hex.toUpperCase(); }
  function altText(p) { return p.ground ? 'On ground' : p.altFt == null ? '–' : ft(p.altFt) + ' ft'; }
  function nextLaunch() {
    var l = sky.launches && sky.launches.launches;
    if (!l) return null;
    var now = Date.now();
    return l.filter(function (x) { return x.net > now - 10 * 60e3; })[0] || null;
  }
  function issNow(d) { // the pass going on right now, if any
    var now = Date.now();
    return d && d.passes ? d.passes.filter(function (p) { return p.start <= now && p.end > now; })[0] || null : null;
  }
  function issNext(d, visibleOnly) {
    var now = Date.now();
    return d && d.passes ? d.passes.filter(function (p) { return p.start > now && (!visibleOnly || p.visible); })[0] || null : null;
  }

  // Main page: the live strip (three small tiles)
  function skyTile(o) {
    var b = el('button', 'sk-tile');
    b.type = 'button';
    var h = el('span', 'sk-h');
    h.innerHTML = svgIcon(o.icon);
    h.appendChild(el('span', '', o.label));
    b.appendChild(h);
    var v = el('b', 'sk-v', o.value);
    if (o.cd) { v.classList.add('sk-cd'); v.setAttribute('data-t', String(o.cd)); v.setAttribute('data-f', 'short'); v.textContent = cdShort(o.cd - Date.now()); }
    b.appendChild(v);
    b.appendChild(el('small', 'sk-s', o.sub));
    b.setAttribute('aria-label', o.label + ': ' + (o.cd ? inWords(o.cd - Date.now()) : o.value) + ', ' + o.sub);
    b.addEventListener('click', o.onTap);
    return b;
  }
  function skyStrip() {
    var row = el('div', 'mn-sky');
    var signin = !getPin();
    // Planes
    var pd = sky.planes, air = airborne(pd);
    var near = air[0];
    row.appendChild(skyTile({ icon: 'plane', label: 'Planes',
      value: signin ? '—' : !pd ? '…' : pd.error && !pd.planes.length ? '—' : air.length ? air.length + ' nearby' : 'None',
      sub: signin ? 'Sign in' : !pd ? 'Loading' : pd.error && !pd.planes.length ? 'Offline' : near ? flightName(near) + ' · ' + (near.altFt != null ? ft(near.altFt) + ' ft' : near.nm + ' nm') : 'Quiet skies',
      onTap: function () { navTo(showPlanes, 'fwd'); } }));
    // Launch
    var n = nextLaunch();
    row.appendChild(skyTile({ icon: 'rocket', label: 'Launch',
      value: signin ? '—' : !sky.launches ? '…' : n ? null : '—', cd: n ? n.net : null,
      sub: signin ? 'Sign in' : !sky.launches ? 'Loading' : n ? (n.rocket || 'SpaceX') + ' · ' + n.status : sky.launches.error ? 'Offline' : 'None scheduled',
      onTap: function () { navTo(showLaunch, 'fwd'); } }));
    // Space Station
    var d = sky.iss, cur = issNow(d), nx = issNext(d, true); // the next pass you can see
    if (cur && !cur.visible) cur = null;
    row.appendChild(skyTile({ icon: 'sat', label: 'ISS',
      value: signin ? '—' : !d ? '…' : cur ? 'Overhead' : nx ? pacTime(nx.start) : d.error ? '—' : 'None',
      sub: signin ? 'Sign in' : !d ? 'Loading' : cur ? 'Look ' + compass(d.now ? d.now.az : cur.maxAz) : nx ? dayWord(nx.start) + ' · ' + nx.maxEl + '° high' : d.error ? 'Loading orbit' : 'No visible pass',
      onTap: function () { navTo(showIss, 'fwd'); } }));
    return row;
  }
  // Countdowns move every second without redrawing the page
  function updateCountdowns() {
    var v = document.querySelector('.view.active');
    if (!v) return;
    var now = Date.now();
    v.querySelectorAll('.sk-cd').forEach(function (e) {
      var t = Number(e.getAttribute('data-t')), f = e.getAttribute('data-f');
      if (f === 'short') e.textContent = cdShort(t - now);
      else if (f === 'in') e.textContent = inWords(t - now);
      else if (f === 'blocks') {
        var p = cdParts(t - now), cells = e.querySelectorAll('b');
        if (cells.length === 4) { cells[0].textContent = pad2(p.d); cells[1].textContent = pad2(p.h); cells[2].textContent = pad2(p.m); cells[3].textContent = pad2(p.s); }
        var lbl = e.parentNode.querySelector('.ln-tm');
        if (lbl) lbl.textContent = t - now > 0 ? 'T minus' : 'T plus';
      }
    });
  }
  var skyTicks = 0, shownLaunch = null;
  setInterval(function () {
    if (document.hidden) return;
    skyTicks++;
    var v = activeView();
    if (v === 'view-main' || v === 'view-launch' || v === 'view-iss') updateCountdowns();
    // the launch on show has gone (10 minutes after liftoff): show the next one
    var n = nextLaunch();
    if ((n && n.id) !== shownLaunch) { shownLaunch = n && n.id; renderMain(); renderLaunch(); }
    if (skyTicks % 5) return;
    if (v === 'view-main') skyLoadMain();
    else if (v === 'view-planes') skyLoad('planes', 10000);
    else if (v === 'view-launch') skyLoad('launches', 5 * 60e3);
    else if (v === 'view-iss') skyLoad('iss', 10000);
    if (v === 'view-iss' && skyTicks % 30 === 0) renderIss(); // "in 3 h 12 min" and the pass list stay current
  }, 1000);

  /* Planes page: a radar around home and the list, nearest first */
  var NEAR_AIRPORTS = [ // shown on the radar for orientation
    { id: 'MXL', lat: 32.6306, lon: -115.2416 }, { id: 'CXL', lat: 32.6695, lon: -115.5133 },
    { id: 'IPL', lat: 32.8342, lon: -115.5786 }, { id: 'NJK', lat: 32.8292, lon: -115.6716 }
  ];
  function showPlanes() { homeView('view-planes'); renderPlanes(); skyLoad('planes', 10000); }
  function altColor(p) { return p.ground ? '#8e8e93' : p.altFt < 10000 ? '#ff9f0a' : p.altFt < 25000 ? '#64d2ff' : '#bf5af2'; }
  function planesRadar(d) { // drawn in units of 1/100 of the radius (iPhone Safari draws tiny SVG text badly)
    var R = d.radiusNm || 30, c = d.center, K = 100;
    var pos = function (lat, lon) { // flat-earth offset (fine at 30 nm)
      var dy = (lat - c.lat) * 60, dx = (lon - c.lon) * 60 * Math.cos(c.lat * Math.PI / 180);
      return { x: dx / R * K, y: -dy / R * K };
    };
    var f = function (n) { return n.toFixed(1); };
    var s = '<svg class="pl-radar" viewBox="-112 -112 224 224" role="img" aria-label="Radar: aircraft within ' + R + ' nautical miles">';
    s += '<defs><radialGradient id="plg"><stop offset="0" stop-color="rgba(120,90,255,0.22)"/><stop offset="1" stop-color="rgba(120,90,255,0.02)"/></radialGradient></defs>';
    s += '<circle r="100" fill="url(#plg)"/>';
    [1 / 3, 2 / 3, 1].forEach(function (r, i) {
      s += '<circle r="' + f(r * K) + '" fill="none" stroke="rgba(255,255,255,' + (i === 2 ? 0.28 : 0.13) + ')" stroke-width="0.6"/>';
      s += '<text x="' + f(r * K * 0.71 + 2) + '" y="' + f(-r * K * 0.71 - 2) + '" class="pl-rl">' + Math.round(R * r) + (i === 2 ? ' nm' : '') + '</text>';
    });
    s += '<path d="M0 -100V100M-100 0H100" stroke="rgba(255,255,255,0.08)" stroke-width="0.5"/>';
    s += '<text x="0" y="-104" class="pl-cmp">N</text><text x="106" y="1" class="pl-cmp">E</text><text x="0" y="108" class="pl-cmp">S</text><text x="-106" y="1" class="pl-cmp">W</text>';
    NEAR_AIRPORTS.forEach(function (a) {
      var p = pos(a.lat, a.lon);
      if (Math.hypot(p.x, p.y) > K) return;
      s += '<rect x="' + f(p.x - 1.8) + '" y="' + f(p.y - 1.8) + '" width="3.6" height="3.6" rx="0.6" fill="none" stroke="rgba(255,255,255,0.5)" stroke-width="0.6"/>';
      s += '<text x="' + f(p.x + 3) + '" y="' + f(p.y + 5.5) + '" class="pl-ap">' + a.id + '</text>';
    });
    s += '<circle r="2.5" fill="#fff"/><circle r="5" fill="none" stroke="rgba(255,255,255,0.45)" stroke-width="0.6"/>';
    d.planes.slice().reverse().forEach(function (p) {
      var q = pos(p.lat, p.lon);
      if (Math.hypot(q.x, q.y) > K * 1.08) return;
      var col = p.emergency ? '#ff453a' : altColor(p);
      s += '<g transform="translate(' + f(q.x) + ' ' + f(q.y) + ')">';
      s += '<g transform="rotate(' + Math.round(p.track || 0) + ') scale(0.34) translate(-12 -12)"><path d="' + PLANE_PATH + '" fill="' + col + '"/></g>';
      if (!p.ground) s += '<text x="5" y="-3.5" class="pl-cs" fill="' + col + '">' + esc(flightName(p)) + '</text>';
      s += '</g>';
    });
    return s + '</svg>';
  }
  var PLANE_PATH = 'M12 2.8c.8 0 1.4.8 1.4 1.8v4.6l7.1 4.3v2l-7.1-2.2v4.4l2.3 1.7v1.8L12 20.1l-3.7 1.1v-1.8l2.3-1.7v-4.4l-7.1 2.2v-2l7.1-4.3V4.6c0-1 .6-1.8 1.4-1.8z';
  function prettyType(t) { return t ? String(t).replace(/\b([A-Z])([A-Z]{3,})\b/g, function (m, a, b) { return a + b.toLowerCase(); }) : ''; } // "BOEING 737" -> "Boeing 737"
  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function planeRow(p) {
    var row = el('div', 'au-row pl-row');
    var ic = el('span', 'lv-ic pl-ic');
    ic.innerHTML = '<svg viewBox="0 0 24 24" style="transform:rotate(' + (p.track || 0) + 'deg)"><path d="' + PLANE_PATH + '" fill="currentColor" stroke="none"/></svg>';
    ic.style.color = p.emergency ? '#ff453a' : altColor(p);
    row.appendChild(ic);
    var t = el('div', 'au-rt');
    var name = el('b', '', flightName(p));
    if (p.military) name.appendChild(el('span', 'pl-tag', 'MIL'));
    if (p.emergency || /^7[567]00$/.test(p.squawk || '')) name.appendChild(el('span', 'pl-tag red', 'SQK ' + (p.squawk || '')));
    t.appendChild(name);
    if (p.route) {
      t.appendChild(el('small', 'pl-route', p.route.from.code + ' → ' + p.route.to.code + (p.route.to.city ? ' · ' + p.route.to.city : '')));
      t.appendChild(el('small', '', [p.route.airline, prettyType(p.desc || p.type)].filter(Boolean).join(' · ')));
    } else t.appendChild(el('small', '', [prettyType(p.desc || p.type) || 'Unknown aircraft', p.reg && p.reg !== flightName(p) ? p.reg : null].filter(Boolean).join(' · ')));
    row.appendChild(t);
    var w = el('div', 'au-rw');
    var alt = el('b', '', altText(p));
    if (!p.ground && p.vs != null && Math.abs(p.vs) >= 300) alt.appendChild(el('span', 'pl-vs', p.vs > 0 ? ' ↑' : ' ↓'));
    w.appendChild(alt);
    w.appendChild(el('small', '', p.nm + ' nm ' + compass(p.brg) + (p.kt != null && !p.ground ? ' · ' + Math.round(p.kt) + ' kt' : '')));
    row.appendChild(w);
    return row;
  }
  function renderPlanes() {
    if (!isView('view-planes')) return;
    var d = sky.planes, air = airborne(d);
    $('plSub').textContent = !getPin() ? 'Sign in to see planes' : !d ? 'Loading…'
      : air.length + (air.length === 1 ? ' aircraft' : ' aircraft') + ' in the air within ' + d.radiusNm + ' nm' + (d.stale ? ' · offline copy' : ' · live');
    var box = $('plBody');
    box.textContent = '';
    if (!d) return;
    var rc = el('div', 'au-box pl-rbox');
    rc.innerHTML = planesRadar(d);
    var key = el('div', 'pl-key');
    [['#ff9f0a', 'Below 10,000 ft'], ['#64d2ff', '10–25,000 ft'], ['#bf5af2', 'Above 25,000 ft']].forEach(function (k) {
      var i = el('span', '', k[1]); i.style.setProperty('--kc', k[0]); key.appendChild(i);
    });
    rc.appendChild(key);
    box.appendChild(rc);
    var list = el('div', 'au-box au-list pl-list');
    if (!d.planes.length) list.appendChild(el('p', 'au-empty', d.error ? 'Could not reach the flight tracker. Trying again…' : 'No aircraft within ' + d.radiusNm + ' nm right now.'));
    d.planes.forEach(function (p) { list.appendChild(planeRow(p)); });
    box.appendChild(list);
  }
  $('plBack').addEventListener('click', function () { navTo(showMain, 'back'); });

  /* Launch page: big countdown to the next SpaceX launch, its details and webcast, and what comes after */
  function showLaunch() { homeView('view-launch'); renderLaunch(); skyLoad('launches', 5 * 60e3); skyLoad('fx', 60000); }
  function statusCls(st) { st = String(st || '').toLowerCase(); return st === 'go' ? 'go' : st === 'success' || st === 'in flight' ? 'fly' : st === 'hold' || st === 'failure' || st === 'partial failure' ? 'bad' : st === 'tbc' ? 'tbc' : 'tbd'; }
  var STATUS_WORDS = { go: 'Go for launch', tbc: 'Date not confirmed', tbd: 'Date to be decided', fly: 'In flight', bad: 'On hold' };
  function renderLaunch() {
    if (!isView('view-launch')) return;
    var d = sky.launches, n = nextLaunch();
    $('lnSub').textContent = !getPin() ? 'Sign in to see launches' : !d ? 'Loading…' : 'SpaceX · updated ' + ago(new Date(d.at).toISOString()) + (d.stale ? ' · offline copy' : '');
    var box = $('lnBody');
    box.textContent = '';
    if (!d) return;
    if (!n) { box.appendChild(el('div', 'au-box au-empty', d.error ? 'Could not reach Launch Library. Trying again soon.' : 'No SpaceX launches scheduled right now.')); return; }
    var hero = el('div', 'au-box ln-hero');
    var top = el('div', 'ln-top');
    top.appendChild(el('span', 'ln-st st-' + statusCls(n.status), n.status));
    top.appendChild(el('span', 'ln-rk', n.rocket));
    hero.appendChild(top);
    hero.appendChild(el('h2', 'ln-name', n.mission || n.name));
    hero.appendChild(el('p', 'ln-tm', n.net - Date.now() > 0 ? 'T minus' : 'T plus'));
    var cd = el('div', 'ln-cd sk-cd');
    cd.setAttribute('data-t', String(n.net)); cd.setAttribute('data-f', 'blocks');
    var p = cdParts(n.net - Date.now());
    [['d', 'Days'], ['h', 'Hours'], ['m', 'Min'], ['s', 'Sec']].forEach(function (k) {
      var c = el('div', 'ln-cell');
      c.appendChild(el('b', '', pad2(p[k[0]])));
      c.appendChild(el('small', '', k[1]));
      cd.appendChild(c);
    });
    hero.appendChild(cd);
    var g = el('div', 'wxc-grid ln-grid');
    wxStat(g, 'Liftoff', pacDate(n.net) + ' · ' + pacTime(n.net));
    if (n.windowEnd && n.windowStart && n.windowEnd - n.windowStart > 60e3) wxStat(g, 'Window', pacTime(n.windowStart) + ' – ' + pacTime(n.windowEnd));
    else wxStat(g, 'Window', 'Instant');
    wxStat(g, 'Pad', n.pad || '–');
    wxStat(g, 'Site', (n.site || '–').replace(/, USA$/, ''));
    if (n.orbit || n.missionType) wxStat(g, 'Mission', [n.missionType, n.orbit].filter(Boolean).join(' · '));
    wxStat(g, 'Status', STATUS_WORDS[statusCls(n.status)] || n.statusName || n.status);
    hero.appendChild(g);
    if (/vandenberg/i.test(n.site || '')) hero.appendChild(el('p', 'ln-note', 'Launches from Vandenberg can often be seen from Mexicali, best just after sunset or before sunrise: look northwest 2 to 4 minutes after liftoff.'));
    if (n.about) hero.appendChild(el('p', 'ln-about', n.about));
    if (n.webcast) {
      var a = el('a', 'ln-watch' + (n.webcastLive ? ' live' : ''), n.webcastLive ? 'Watch live now' : 'Webcast link');
      a.href = n.webcast; a.target = '_blank'; a.rel = 'noopener';
      hero.appendChild(a);
    }
    box.appendChild(hero);
    box.appendChild(fxCard('launch'));
    var rest = d.launches.filter(function (x) { return x.net > Date.now() - 10 * 60e3 && x.id !== n.id; }).slice(0, 6);
    if (rest.length) {
      box.appendChild(el('p', 'au-lbl', 'After that'));
      var list = el('div', 'au-box au-list');
      rest.forEach(function (x) {
        var row = el('div', 'au-row');
        row.appendChild(ico('rocket'));
        var t = el('div', 'au-rt');
        t.appendChild(el('b', '', x.mission || x.name));
        t.appendChild(el('small', '', x.rocket + ' · ' + (x.site || '').split(',')[0]));
        row.appendChild(t);
        var w = el('div', 'au-rw');
        w.appendChild(el('b', '', new Date(x.net).toLocaleDateString('en-US', { timeZone: 'America/Tijuana', month: 'short', day: 'numeric' })));
        var sm = el('small', '', pacTime(x.net) + ' · ');
        sm.appendChild(el('span', 'ln-st sm st-' + statusCls(x.status), x.status));
        w.appendChild(sm);
        row.appendChild(w);
        list.appendChild(row);
      });
      box.appendChild(list);
    }
  }
  $('lnBack').addEventListener('click', function () { navTo(showMain, 'back'); });

  /* Space Station page: the next pass you can see, where the station is now, and every pass for 3 days */
  function showIss() { homeView('view-iss'); renderIss(); skyLoad('iss', 10000); skyLoad('fx', 60000); }
  function stat2(box, label, value, sub) { wxStat(box, label, value); box.lastChild.appendChild(el('span', 'is-s2', sub)); }
  function passDir(p) { return compass(p.startAz) + ' → ' + compass(p.endAz); }
  function issMap(d) {
    var land = window.WORLD_LAND || [];
    var X = function (lon) { return ((lon + 180) / 360 * 360).toFixed(1); }, Y = function (lat) { return ((90 - lat) / 180 * 180).toFixed(1); };
    var s = '<svg class="is-map" viewBox="0 18 360 128" preserveAspectRatio="xMidYMid slice" role="img" aria-label="World map with the Space Station\'s path">';
    s += '<rect x="0" y="0" width="360" height="180" fill="rgba(10,8,30,0.55)"/>';
    land.forEach(function (poly) {
      s += '<path d="M' + poly.map(function (q) { return X(q[0]) + ' ' + Y(q[1]); }).join('L') + 'Z" fill="rgba(185,168,255,0.24)" stroke="rgba(185,168,255,0.38)" stroke-width="0.4"/>';
    });
    // the path, split where it crosses the date line; past part faint, future part bright
    var tr = d.track || [], mid = 45, seg = function (pts, cls) {
      var out = '', run = [];
      pts.forEach(function (q, i) {
        if (i && Math.abs(q[1] - pts[i - 1][1]) > 180) { if (run.length > 1) out += '<polyline class="' + cls + '" points="' + run.join(' ') + '"/>'; run = []; }
        run.push(X(q[1]) + ',' + Y(q[0]));
      });
      if (run.length > 1) out += '<polyline class="' + cls + '" points="' + run.join(' ') + '"/>';
      return out;
    };
    s += seg(tr.slice(0, mid + 1), 'is-past') + seg(tr.slice(mid), 'is-next');
    var h = d.home;
    if (h) s += '<circle cx="' + X(h.lon) + '" cy="' + Y(h.lat) + '" r="2" fill="#fff"/><text x="' + (Number(X(h.lon)) + 3.5) + '" y="' + (Number(Y(h.lat)) + 1.5) + '" class="is-home">Home</text>';
    if (d.now) s += '<circle cx="' + X(d.now.lon) + '" cy="' + Y(d.now.lat) + '" r="6" fill="rgba(100,210,255,0.25)"/><circle cx="' + X(d.now.lon) + '" cy="' + Y(d.now.lat) + '" r="2.6" fill="#64d2ff" stroke="#fff" stroke-width="0.8"/>';
    return s + '</svg>';
  }
  function renderIss() {
    if (!isView('view-iss')) return;
    var d = sky.iss;
    $('isSub').textContent = !getPin() ? 'Sign in to see passes' : !d ? 'Loading…' : d.error ? d.error : 'Passes over home for the next 3 days';
    var box = $('isBody');
    box.textContent = '';
    if (!d || !d.now) return;
    var cur = issNow(d), nv = issNext(d, true), any = issNext(d, false);
    // Hero: overhead now, or the next pass you can see
    var hero = el('div', 'au-box is-hero');
    var p = cur || nv || any;
    hero.appendChild(el('p', 'is-k', cur ? (cur.visible ? 'Overhead now · look up' : 'Overhead now · not visible') : nv ? 'Next pass you can see' : 'Next pass'));
    if (p) {
      var big = el('div', 'is-big');
      big.appendChild(el('b', '', cur ? compass(d.now.az) + ' · ' + Math.round(d.now.el) + '°' : pacTime(p.start)));
      big.appendChild(el('span', '', cur ? 'until ' + pacTime(cur.end) : dayWord(p.start) + ', ' + pacDate(p.start).split(', ')[1]));
      hero.appendChild(big);
      if (!cur) { var cd = el('p', 'is-in sk-cd', inWords(p.start - Date.now())); cd.setAttribute('data-t', String(p.start)); cd.setAttribute('data-f', 'in'); hero.appendChild(cd); }
      var g = el('div', 'wxc-grid');
      stat2(g, 'Appears', compass(p.startAz), pacTime(p.start));
      stat2(g, 'Highest', p.maxEl + '°', compass(p.maxAz) + ' · ' + pacTime(p.max || p.start));
      stat2(g, 'Leaves', compass(p.endAz), pacTime(p.end));
      hero.appendChild(g);
      if (p.visible) hero.appendChild(el('p', 'ln-note', 'Look ' + COMPASS_LONG[compass(p.startAz)] + ' at ' + pacTime(p.start) + '. It rises to ' + p.maxEl + '° (' + (p.maxEl >= 60 ? 'almost straight up' : p.maxEl >= 30 ? 'about halfway up' : 'low over the horizon') + ') and is gone in ' + Math.max(1, Math.round((p.end - p.start) / 60000)) + ' minutes.'));
      else if (!nv) hero.appendChild(el('p', 'ln-note', 'No visible passes in the next 3 days: the station only shows up in the hours after sunset or before sunrise, when it is still in sunlight.'));
    } else hero.appendChild(el('p', 'au-empty', 'No passes found in the next 3 days.'));
    box.appendChild(hero);
    // Where it is now
    var mc = el('div', 'au-box is-mapbox');
    mc.innerHTML = issMap(d);
    var lg = el('div', 'wxc-grid');
    var n = d.now;
    stat2(lg, 'Position', Math.abs(n.lat).toFixed(1) + '°' + (n.lat >= 0 ? 'N' : 'S'), Math.abs(n.lon).toFixed(1) + '°' + (n.lon >= 0 ? 'E' : 'W'));
    stat2(lg, 'Altitude', ft(n.altKm) + ' km', ft(n.altKm / 1.609) + ' miles');
    stat2(lg, 'Speed', ft(n.kmh), 'km/h');
    mc.appendChild(lg);
    mc.appendChild(el('p', 'is-lit', (n.sunlit ? 'In sunlight' : 'In Earth\'s shadow') + ' · ' + ft(n.km) + ' km from home'));
    box.appendChild(mc);
    box.appendChild(fxCard('iss'));
    // Every pass
    box.appendChild(el('p', 'au-lbl', 'All passes'));
    var list = el('div', 'au-box au-list');
    d.passes.forEach(function (x) {
      var row = el('div', 'au-row' + (x.visible ? '' : ' is-dim'));
      row.appendChild(ico('sat'));
      var t = el('div', 'au-rt');
      t.appendChild(el('b', '', dayWord(x.start) + ' · ' + pacTime(x.start)));
      t.appendChild(el('small', '', Math.max(1, Math.round((x.end - x.start) / 60000)) + ' min · max ' + x.maxEl + '° · ' + passDir(x)));
      row.appendChild(t);
      var w = el('div', 'au-rw');
      w.appendChild(el('span', 'is-tag' + (x.visible ? ' vis' : ''), x.visible ? 'Visible' : x.why === 'shadow' ? 'In shadow' : 'Daylight'));
      row.appendChild(w);
      list.appendChild(row);
    });
    if (!d.passes.length) list.appendChild(el('p', 'au-empty', 'No passes in the next 3 days.'));
    box.appendChild(list);
    if (d.check && d.check.errKm != null && d.check.errKm > 200) box.appendChild(el('p', 'ln-note', 'The orbit is being updated; pass times may be off by a few minutes.'));
  }
  $('isBack').addEventListener('click', function () { navTo(showMain, 'back'); });

  /* Light modes: switches on Automations (all of them) and on the Launch and Space Station pages (their own) */
  var FX_UI = {
    weather: { name: 'Weather colors', icon: 'plane', sub: 'Lights that are on follow the flight category at Mexicali' },
    music: { name: 'Music mode', icon: 'music', sub: 'Lights that are on take the color of the album cover playing' },
    launch: { name: 'Launch glow', icon: 'rocket', sub: 'Lights glow orange for 2 minutes at SpaceX liftoff', test: 'launch' },
    iss: { name: 'Space Station alert', icon: 'sat', sub: 'Lights turn blue while the station passes over, when you can see it', test: 'iss' },
    quiet: { name: 'Quiet hours', icon: 'moon', sub: 'No launch or station alerts from 11 PM to 7 AM' }
  };
  var FX_ORDER = ['weather', 'music', 'launch', 'iss', 'quiet'];
  var fxBusy = false;
  async function fxSet(k, v) {
    if (!sky.fx) return;
    var prev = sky.fx.settings[k];
    sky.fx.settings[k] = v;
    renderFx(); renderLaunch(); renderIss();
    var body = {}; body[k] = v;
    var r = await api('/api/fx', { method: 'POST', body: body });
    if (r.status === 200 && r.data && r.data.settings) { sky.fx = r.data; say(FX_UI[k].name, v ? 'On' : 'Off'); }
    else { sky.fx.settings[k] = prev; say(r.data.error || 'Could not save'); }
    renderFx(); renderLaunch(); renderIss();
  }
  async function fxTest(kind) {
    if (fxBusy) return;
    fxBusy = true;
    var r = await api('/api/fx/test/' + kind, { method: 'POST' });
    fxBusy = false;
    if (r.status === 200) { say('Trying it', 'lights change for 8 seconds'); setTimeout(function () { loadLights({ silent: true }); }, 9500); }
    else say(r.data.error || 'Could not try it');
  }
  function wxTestKind() { var a = pickStation(); return a && !a.missing && a.cat ? a.cat.toLowerCase() : 'vfr'; }
  function fxSwitch(k) {
    var on = !!(sky.fx && sky.fx.settings[k]);
    var sw = el('button', 'lv-switch');
    sw.type = 'button';
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', on ? 'true' : 'false');
    sw.setAttribute('aria-label', FX_UI[k].name);
    var sp = sky.fx && sky.fx.spotify;
    sw.disabled = !sky.fx || (k === 'music' && !on && !(sp && sp.connected));
    sw.addEventListener('click', function () { fxSet(k, !on); });
    return sw;
  }
  function fxRow(k) {
    var ui = FX_UI[k], row = el('div', 'au-row fx-row');
    row.appendChild(ico(ui.icon));
    var t = el('div', 'au-rt');
    t.appendChild(el('b', '', ui.name));
    t.appendChild(el('small', '', ui.sub));
    if (k === 'weather') {
      var lg = el('small', 'fx-legend');
      [['VFR', '#00ff46'], ['MVFR', '#006eff'], ['IFR', '#ff1400'], ['LIFR', '#ff00c8']].forEach(function (c) { var i = el('span', '', c[0]); i.style.setProperty('--dc', c[1]); lg.appendChild(i); });
      t.appendChild(lg);
    }
    row.appendChild(t);
    var test = ui.test || (k === 'weather' ? wxTestKind() : k === 'music' && sky.fx && sky.fx.spotify && sky.fx.spotify.connected ? 'music' : null);
    if (test) {
      var tb = el('button', 'fx-try', 'Try');
      tb.type = 'button';
      tb.setAttribute('aria-label', 'Try ' + ui.name);
      tb.addEventListener('click', function () { fxTest(test); });
      row.appendChild(tb);
    }
    row.appendChild(fxSwitch(k));
    return row;
  }
  // The card on the Launch and Space Station pages
  function fxCard(k) {
    var c = el('div', 'au-box au-list fx-box');
    c.appendChild(fxRow(k));
    if (sky.fx && sky.fx.settings.quiet && sky.fx.settings[k]) c.appendChild(el('p', 'fx-note', 'Held during quiet hours (11 PM to 7 AM). Change it on Automations.'));
    return c;
  }
  function spotifyBox() {
    var sp = sky.fx && sky.fx.spotify;
    var b = el('div', 'fx-sp');
    var logo = el('span', 'fx-splogo');
    logo.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#1ed760" stroke="none"/><path d="M7 9.3c3.5-1 7.3-.7 10.3 1M7.6 12.4c2.8-.8 5.8-.5 8.3.9M8.2 15.3c2.2-.6 4.4-.4 6.4.7" stroke="#000" stroke-width="1.6" fill="none" stroke-linecap="round"/></svg>';
    b.appendChild(logo);
    var t = el('div', 'au-rt');
    if (!sp || !sp.configured) {
      t.appendChild(el('b', '', 'Spotify not set up'));
      t.appendChild(el('small', '', 'Needs a free Spotify developer app: add its keys in Railway (Claude has the steps).'));
      b.appendChild(t);
      return b;
    }
    if (!sp.connected) {
      t.appendChild(el('b', '', 'Spotify not connected'));
      t.appendChild(el('small', '', sp.error || 'Sign in once so Music mode can see what is playing.'));
      b.appendChild(t);
      if (spLogin && Date.now() - spLogin.at < 5 * 60e3) {
        var a = el('a', 'fx-connect', 'Connect');
        a.href = spLogin.url; a.target = '_blank'; a.rel = 'noopener';
        b.appendChild(a);
      } else {
        b.appendChild(el('span', 'fx-connect wait', '…'));
        loadSpLogin();
      }
      return b;
    }
    var np = sky.spotifyNow;
    t.appendChild(el('b', '', 'Spotify' + (sp.user ? ' · ' + sp.user : '')));
    var s = el('small', '', np && np.playing ? np.title + ' · ' + np.artist : sp.error || 'Nothing playing right now');
    if (np && np.playing && np.color) { var dot = el('i', 'mn-dot'); dot.style.setProperty('--dc', css(np.color)); s.insertBefore(dot, s.firstChild); }
    t.appendChild(s);
    b.appendChild(t);
    var x = el('button', 'fx-try', 'Disconnect');
    x.type = 'button';
    x.addEventListener('click', async function () {
      var r = await api('/api/spotify/disconnect', { method: 'POST' });
      if (r.status === 200) { sky.fx.spotify = r.data; sky.spotifyNow = null; say('Spotify', 'Disconnected'); }
      renderFx();
    });
    b.appendChild(x);
    return b;
  }
  async function loadSpLogin() {
    if (loadSpLogin.busy) return;
    loadSpLogin.busy = true;
    var r = await api('/api/spotify/login', { method: 'POST' });
    loadSpLogin.busy = false;
    if (r.status === 200 && r.data.url) { spLogin = { url: r.data.url, at: Date.now() }; renderFx(); }
  }
  async function loadSpotifyNow() {
    var r = await api('/api/spotify', { quiet: true });
    if (r.status === 200 && r.data) { if (sky.fx) sky.fx.spotify = r.data; sky.spotifyNow = r.data.now; renderFx(); }
  }
  function renderFx() {
    var box = $('auFx');
    if (!box || !isView('view-auto')) return;
    box.textContent = '';
    if (!sky.fx) { box.appendChild(el('p', 'au-empty', getPin() ? 'Loading…' : 'Sign in to see the light modes.')); return; }
    var f = sky.fx;
    if (f.alert || f.applied) {
      var now = el('div', 'fx-now');
      var c = f.alert ? (f.alert.kind === 'iss' ? { r: 0, g: 80, b: 255 } : f.alert.kind === 'launch' ? { r: 255, g: 90, b: 0 } : null) : f.applied.color;
      if (c) { var d = el('i', 'mn-dot'); d.style.setProperty('--dc', css(c)); now.appendChild(d); }
      now.appendChild(el('span', '', f.alert ? 'Now: ' + f.alert.label + ' · until ' + pacTime(f.alert.until) : 'Now: ' + (f.applied.source === 'music' ? '♪ ' : '') + f.applied.label));
      box.appendChild(now);
    }
    FX_ORDER.forEach(function (k) {
      box.appendChild(fxRow(k));
      if (k === 'music') box.appendChild(spotifyBox());
    });
    box.appendChild(el('p', 'fx-note', 'Weather and music colors only change lights that are already on, and never turn one on. Turn them off and each light gets its own color back. Music wins over weather while a song plays.'));
  }

  // Scenes: one tap sets brightness and white (or color) together
  var SCENES = [
    { n: 'Reading', i: 'book', b: 100, k: 4100 },
    { n: 'Relax', i: 'sofa', b: 45, k: 2700 },
    { n: 'Focus', i: 'focus', b: 100, k: 5000 },
    { n: 'Movie night', i: 'film', b: 18, c: { r: 94, g: 92, b: 230 }, k: 2200 },
    { n: 'Night light', i: 'moon', b: 8, k: 2200 }
  ];
  function scenePatch(l, s) {
    var p = { on: true };
    if (l.canDim) p.brightness = s.b;
    if (s.c && l.canColor) p.color = s.c;
    else if (l.canTemp) p.temperature = s.k;
    return p;
  }
  function sceneOn(l, s) {
    if (!l.on) return false;
    var p = scenePatch(l, s);
    if (p.brightness != null && l.brightness !== p.brightness) return false;
    if (p.color) return l.mode === 'color' && sameColor(l.color, p.color);
    if (p.temperature != null) return l.mode !== 'color' && Math.abs((l.temp || 0) - p.temperature) <= 300;
    return true;
  }
  function buildScenes(l) {
    var box = $('lvScenes');
    box.textContent = '';
    var show = l.available && (l.canDim || l.canTemp);
    box.hidden = !show; $('lvScenesLbl').hidden = !show;
    if (!show) return;
    SCENES.forEach(function (s) {
      var p = scenePatch(l, s);
      var b = el('button', 'lv-card lv-rowc lv-scene');
      b.type = 'button';
      b.setAttribute('aria-pressed', sceneOn(l, s) ? 'true' : 'false');
      b.appendChild(ico(s.i));
      var t = el('span', 'lv-body');
      t.appendChild(el('b', '', s.n));
      t.appendChild(el('span', 'lv-meta', (p.brightness != null ? p.brightness + '%' : 'On') + (p.color ? ' · Color' : p.temperature ? ' · ' + p.temperature + ' K' : '')));
      b.appendChild(t);
      var ck = el('span', 'lv-ck');
      ck.innerHTML = '<svg viewBox="0 0 24 24">' + ICO.check + '</svg>';
      b.appendChild(ck);
      b.addEventListener('click', function () { setLight(l.id, p); });
      box.appendChild(b);
    });
  }

  var DEFAULT_SCHEDULE = { enabled: false, from: '20:00', to: '23:50' };
  function tzLabel() { return scheduleTz === 'America/Tijuana' || scheduleTz === 'America/Los_Angeles' ? 'Pacific time' : scheduleTz; }

  // The daily on/off schedule card, drawn into the Lights page or into the Automations page
  function buildSchedule(l, box) {
    box = box || $('lvSchedule');
    box.textContent = '';
    var s = schedules[l.id] || DEFAULT_SCHEDULE;
    box.classList.toggle('dim', !s.enabled);
    var head = el('div', 'lv-row');
    head.appendChild(el('div', 'lv-h', box.id !== 'lvSchedule' && lights.length > 1 ? l.name + ' · every day' : 'Every day'));
    var sw = el('button', 'lv-switch');
    sw.type = 'button';
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', s.enabled ? 'true' : 'false');
    sw.setAttribute('aria-label', l.name + ' schedule');
    sw.addEventListener('click', function () { saveSchedule(l, { enabled: !s.enabled }); });
    head.appendChild(sw);
    box.appendChild(head);

    var times = el('div', 'lv-times');
    function timePill(label, key) {
      var pill = el('label', 'lv-time');
      pill.appendChild(el('span', '', label));
      var inp = document.createElement('input');
      inp.type = 'time';
      inp.value = s[key];
      inp.setAttribute('aria-label', label + ' time');
      inp.addEventListener('change', function () { if (inp.value) saveSchedule(l, (function (o) { o[key] = inp.value; return o; })({})); });
      pill.appendChild(inp);
      return pill;
    }
    times.appendChild(timePill('From:', 'from'));
    times.appendChild(el('span', 'lv-dash'));
    times.appendChild(timePill('To:', 'to'));
    box.appendChild(times);
    box.appendChild(el('p', 'lv-note', s.enabled
      ? 'On at ' + fmt12(s.from) + ', off at ' + fmt12(s.to) + ' every day · ' + tzLabel()
      : 'Turn this on to switch the light automatically every day.'));
  }

  function scheduleChanged(l) { if (selId === l.id) buildSchedule(l); renderAuto(); renderMain(); }
  async function saveSchedule(l, patch) {
    var cur = schedules[l.id] || DEFAULT_SCHEDULE;
    var next = Object.assign({}, cur, patch);
    schedules[l.id] = next;
    scheduleChanged(l);
    var r = await api('/api/schedules/' + encodeURIComponent(l.id), { method: 'POST', body: next });
    if (r.status === 200 && r.data.schedule) {
      schedules[l.id] = r.data.schedule;
      if (typeof patch.enabled === 'boolean') say(l.name, patch.enabled ? 'Schedule on' : 'Schedule off', lightColor(l));
      scheduleChanged(l);
      return;
    }
    schedules[l.id] = cur;
    scheduleChanged(l);
    say(r.data.error || 'Could not save the schedule', '', '#ff3b30');
  }

  async function loadSchedules() {
    var r = await api('/api/schedules');
    if (r.status === 200 && r.data.schedules) { schedules = r.data.schedules; scheduleTz = r.data.tz || scheduleTz; }
  }

  function renderLights() {
    renderLightsPage();
    renderMain();
    renderAuto();
    loadMainEnergy();
    renderQuick();
    if ($('view-stats').classList.contains('active') && lastServer) renderStats(lastServer);
  }

  function renderLightsPage() {
    hideMsg();
    var pills = $('lvPills');
    var keep = pills.scrollLeft;
    pills.textContent = '';
    if (!lights.length) { $('lvStage').hidden = true; showMsg('No lights found in your Hubspace account.'); return; }
    if (!lights.some(function (x) { return x.id === selId; })) {
      selId = (lights.filter(function (x) { return x.available; })[0] || lights[0]).id;
    }
    lights.forEach(function (x) {
      var b = el('button', 'lv-pill' + (x.available ? '' : ' offline'), x.name);
      b.type = 'button';
      b.setAttribute('aria-pressed', x.id === selId ? 'true' : 'false');
      b.addEventListener('click', function () {
        selId = x.id;
        try { localStorage.setItem(SEL_KEY, selId); } catch (e) {}
        renderLights();
      });
      pills.appendChild(b);
    });
    pills.scrollLeft = keep;

    var l = lights.filter(function (x) { return x.id === selId; })[0];
    $('lvStage').hidden = false;
    var t = $('lvTitle');
    t.textContent = l.name + ' ';
    var pen = el('span', 'lv-edit');
    pen.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4z"/></svg>';
    t.appendChild(pen);
    t.onclick = function () { renameLight(l); };
    $('lvSub').textContent = bigSub(l);
    paintLamp(lampState(l));
    paintBig(l);
    buildTemps(l);
    buildControls(l);
    buildScenes(l);
    buildSchedule(l);
  }

  async function setLight(id, patch, quiet) {
    var l = lights.filter(function (x) { return x.id === id; })[0];
    if (!l) return;
    var prev = { on: l.on, brightness: l.brightness, temp: l.temp, color: l.color, mode: l.mode };
    if (typeof patch.on === 'boolean') l.on = patch.on;
    if (typeof patch.brightness === 'number') l.brightness = patch.brightness;
    if (typeof patch.temperature === 'number') { l.temp = patch.temperature; l.mode = 'white'; }
    if (patch.color) { l.color = patch.color; l.mode = 'color'; }
    renderLights();

    var r = await api('/api/lights/' + encodeURIComponent(id), { method: 'POST', body: patch });
    if (r.status === 200 && r.data.light) {
      lights = lights.map(function (x) { return x.id === id ? applyName(r.data.light) : x; });
      if (!document.activeElement || document.activeElement.type !== 'range') renderLights();
      return r;
    }
    l.on = prev.on;
    l.brightness = prev.brightness;
    l.temp = prev.temp;
    l.color = prev.color;
    l.mode = prev.mode;
    renderLights();
    if (r.status === 401) { setPin(''); toast('Wrong PIN', '#ff3b30'); }
    else toast(r.data.error || 'Could not change the light', '#ff3b30');
    return r;
  }

  // Tap the lamp itself to switch the selected light on or off
  (function () {
    var hero = document.querySelector('.lv-hero');
    if (!hero) return;
    hero.style.cursor = 'pointer';
    hero.addEventListener('click', function () {
      var l = lights.filter(function (x) { return x.id === selId; })[0];
      if (!l || !l.available) return;
      setLight(l.id, { on: !l.on });
    });
  })();

  async function loadLights(opts) {
    opts = opts || {};
    if (lightsLoading) return;
    if (faceOn() && !memPin) return; // locked
    lightsLoading = true;
    try {
      if (!opts.silent) { showMsg('Loading lights…'); lightMsg.insertBefore(loaderOne(), lightMsg.firstChild); }
      var pinHint = '';
      var otpHint = '';
      for (var attempt = 0; attempt < 5; attempt++) {
        if (!getPin()) {
          var pin = await askInput({
            title: 'Enter PIN',
            hint: pinHint || 'This is the APP_PIN you set in Railway. It keeps other people from using your lights.',
            label: 'PIN', type: 'password', ok: 'Unlock'
          });
          if (!pin) { showMsg('Enter your PIN to control the lights.', 'Enter PIN', function () { loadLights(); }); return; }
          setPin(pin);
        }
        var r = await api('/api/lights' + (opts.force ? '?refresh=1' : ''));
        if (r.status === 200) { lights = (r.data.lights || []).map(applyName); await Promise.all([loadSchedules(), loadRoutines()]); renderLights(); return; }
        if (r.status === 401) { setPin(''); pinHint = 'Wrong PIN. Try again.'; continue; }
        if (r.status === 409 && r.data.status === 'otp_required') {
          var code = await askInput({
            title: 'Hubspace code',
            hint: otpHint || r.data.hint || 'Hubspace emailed you a login code. Enter it here.',
            label: 'Code', inputmode: 'numeric', ok: 'Verify'
          });
          if (!code) { showMsg('Hubspace needs the login code from your email.', 'Enter code', function () { loadLights(); }); return; }
          var o = await api('/api/otp', { method: 'POST', body: { code: code } });
          otpHint = o.status === 200 ? '' : (o.data.error || 'That code did not work. Try again.');
          continue;
        }
        showMsg(r.data.error || 'Could not load lights.', 'Try again', function () { loadLights({ force: true }); });
        return;
      }
      showMsg('Could not sign in. Try again.', 'Try again', function () { loadLights(); });
    } finally {
      lightsLoading = false;
    }
  }

  $('refreshBtn').addEventListener('click', function () { loadLights({ force: true }); });
  async function setAll(on) {
    for (var i = 0; i < lights.length; i++) {
      if (lights[i].available && lights[i].on !== on) {
        var r = await setLight(lights[i].id, { on: on }, true);
        if (!r || r.status !== 200) break;
      }
    }
  }
  $('allOn').addEventListener('click', function () { setAll(true); });
  $('allOff').addEventListener('click', function () { setAll(false); });

  // Home: the bulb circle on the Lights chip. Any light on -> all off; all off -> all on.
  var homeToggling = false;
  async function toggleAllFromHome() {
    if (homeToggling) return;
    if (!getPin() || !lights.length) { goLightsAt(null); return; } // the Lights page asks for the PIN / loads the lights
    var usable = lights.filter(function (l) { return l.available; });
    if (!usable.length) { toast('No light is reachable right now', '#ff3b30'); return; }
    homeToggling = true;
    try { await setAll(!usable.some(function (l) { return l.on; })); }
    finally { homeToggling = false; }
  }

  // Keep the list fresh while the Lights tab is open
  setInterval(function () {
    var open = ['view-lights', 'view-main', 'view-auto'].some(function (v) { return $(v).classList.contains('active'); });
    var dragging = document.activeElement && document.activeElement.tagName === 'INPUT';
    if (open && !document.hidden && !dragging && getPin() && lights.length) loadLights({ silent: true });
    if (!document.hidden && ($('view-main').classList.contains('active') || $('view-requests').classList.contains('active'))) loadRequests(); // new Shift Board requests
  }, 30000);

  /* ---------- widget tiles: Home quick access + Stats ---------- */
  var srvWrap = $('srvWrap');
  var quickTiles = $('quickTiles');
  var statTiles = $('statTiles');
  var lastServer = null;

  function sec(ms) { return ms == null ? null : (ms / 1000).toFixed(1) + 's'; }
  function ago(iso) {
    var d = (Date.now() - Date.parse(iso)) / 1000;
    if (!(d >= 60)) return 'just now';
    if (d < 3600) return Math.floor(d / 60) + 'm ago';
    if (d < 86400) return Math.floor(d / 3600) + 'h ago';
    return Math.floor(d / 86400) + 'd ago';
  }
  function dur(secs) {
    var d = Math.floor(secs / 86400), h = Math.floor(secs % 86400 / 3600), m = Math.floor(secs % 3600 / 60);
    return d ? d + 'd ' + h + 'h' : h ? h + 'h ' + m + 'm' : m + 'm';
  }
  function inDur(min) { return min >= 60 ? Math.floor(min / 60) + 'h ' + (min % 60) + 'm' : min + 'm'; }
  function displayName(id, fallback) { return (names && names[id]) || fallback || 'a light'; }

  // Small hanging lamp drawn inside a tile; color and glow follow the light
  function lampArt(st) {
    var w = el('div', 'tile-art');
    w.style.setProperty('--lamp-rgb', st.rgb);
    w.style.setProperty('--glow', st.glow);
    w.innerHTML = '<span class="ta-glow"></span><svg viewBox="0 0 84 176" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' +
      '<line x1="42" y1="64" x2="42" y2="98" stroke="#000" stroke-width="1.6"/>' +
      '<path d="M38 96 L46 96 C47 114 58 130 74 142 L10 142 C26 130 37 114 38 96 Z" fill="#2e2e33"/>' +
      '<ellipse cx="42" cy="143" rx="32" ry="4.2" fill="#c89a66"/><ellipse class="ta-d" cx="42" cy="144" rx="26.5" ry="2.8"/></svg>';
    return w;
  }
  function tileSwitch(on, disabled, label, handler) {
    var sw = el('button', 'lv-switch');
    sw.type = 'button';
    sw.disabled = !!disabled;
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', on ? 'true' : 'false');
    sw.setAttribute('aria-label', label);
    sw.addEventListener('click', function (e) { e.stopPropagation(); handler(); });
    return sw;
  }
  function goTab(name) { var t = document.querySelector('.tab[data-view="' + name + '"]'); if (t) t.click(); }

  // ---------- Dotted glow (original code, same behaviour as Aceternity "Dotted Glow Background") ----------
  // A canvas of dots in a staggered grid. Each dot fades in and out on its own triangle wave.
  // Only the dots that are glowing take the severity colour; resting dots stay neutral grey.
  var DG = { items: [], running: false, seen: null };
  var DG_STOPS = [[0, [36, 104, 255]], [1, [255, 208, 64]], [2, [255, 140, 30]], [3, [255, 59, 48]]];
  function sevRGB(level) {
    var l = Math.max(0, Math.min(3, level || 0));
    for (var i = 1; i < DG_STOPS.length; i++) {
      if (l <= DG_STOPS[i][0]) {
        var a = DG_STOPS[i - 1], b = DG_STOPS[i], k = (l - a[0]) / (b[0] - a[0]);
        return [0, 1, 2].map(function (j) { return Math.round(a[1][j] + (b[1][j] - a[1][j]) * k); });
      }
    }
    return DG_STOPS[3][1];
  }
  function dgBuild(it) {
    var w = it.cv.clientWidth, h = it.cv.clientHeight;
    if (!w || !h) return false;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    it.cv.width = Math.round(w * dpr); it.cv.height = Math.round(h * dpr);
    it.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    it.w = w; it.h = h; it.dots = [];
    var gap = it.gap, rows = Math.ceil(h / gap) + 2, cols = Math.ceil(w / gap) + 2;
    for (var r = -1; r < rows; r++) for (var c = -1; c < cols; c++) {
      it.dots.push({ x: c * gap + (r % 2 ? gap / 2 : 0), y: r * gap, ph: Math.random() * 2, sp: 0.4 + Math.random() * 0.9 });
    }
    return true;
  }
  function dgDraw(it, t) {
    var ctx = it.ctx;
    ctx.clearRect(0, 0, it.w, it.h);
    var rgb = it.rgb, glowCol = 'rgb(' + rgb.join(',') + ')';
    for (var i = 0; i < it.dots.length; i++) {
      var d = it.dots[i];
      var lin = Math.abs(((t * d.sp + d.ph) % 2) - 1);   // triangle wave 0..1
      var a = 0.25 + 0.55 * lin;                          // alpha 0.25..0.8
      var g = a > 0.6 ? Math.min(1, (a - 0.6) / 0.12) : 0; // 0..1, only above 0.6, reaches full colour quickly
      if (g > 0) {
        ctx.shadowBlur = 7 * g * it.k; ctx.shadowColor = glowCol;
        ctx.fillStyle = 'rgba(' + [0, 1, 2].map(function (j) { return Math.round(NEUTRAL[j] + (rgb[j] - NEUTRAL[j]) * g); }).join(',') + ',' + (Math.min(1, a + 0.15) * it.k) + ')';
      } else {
        ctx.shadowBlur = 0;
        ctx.fillStyle = 'rgba(' + NEUTRAL.join(',') + ',' + (a * 0.38 * it.k) + ')';
      }
      ctx.beginPath(); ctx.arc(d.x, d.y, it.r, 0, 6.2832); ctx.fill();
    }
    ctx.shadowBlur = 0;
  }
  var NEUTRAL = [105, 112, 132];
  function dgFrame(ms) {
    var live = 0;
    DG.items = DG.items.filter(function (it) {
      if (!it.cv.isConnected) { if (DG.seen) DG.seen.unobserve(it.cv); return false; }
      return true;
    });
    DG.items.forEach(function (it) {
      if (!it.visible || document.hidden) return;
      if (it.cv.clientWidth !== it.w || it.cv.clientHeight !== it.h) { if (!dgBuild(it)) return; }
      live++;
      dgDraw(it, ms / 1000);
    });
    if (DG.items.length && !REDUCED) requestAnimationFrame(dgFrame); else DG.running = false;
  }
  var REDUCED = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  // level: 0 = good (blue), 1 = yellow, 2 = orange, 3 = red (values in between blend)
  function dotGlow(host, level, opts) {
    opts = opts || {};
    var cv = document.createElement('canvas');
    cv.className = 'dg-cv';
    host.classList.add('dg');
    host.insertBefore(cv, host.firstChild);
    var it = { cv: cv, ctx: cv.getContext('2d'), gap: opts.gap || 11, r: opts.radius || 1.7, rgb: Array.isArray(level) ? level : sevRGB(level), k: opts.intensity == null ? 1 : opts.intensity, dots: [], w: 0, h: 0, visible: true };
    DG.items.push(it);
    if ('IntersectionObserver' in window) {
      if (!DG.seen) DG.seen = new IntersectionObserver(function (es) {
        es.forEach(function (e) { DG.items.forEach(function (x) { if (x.cv === e.target) x.visible = e.isIntersecting; }); });
      });
      it.visible = false; DG.seen.observe(cv);
    }
    if (REDUCED) { requestAnimationFrame(function () { if (dgBuild(it)) dgDraw(it, 1.3); }); }
    else if (!DG.running) { DG.running = true; requestAnimationFrame(dgFrame); }
    return it;
  }


  // ---------- World map (original code, same look and behaviour as Aceternity "World Map", dark version) ----------
  // Dotted land (dots only where land is), glowing arcs that draw in one after another, pulsing end points.
  var WM_COLOR = '#0ea5e9';
  var WM_ROUTES = [ // the demo's six routes: [from lat, lng, to lat, lng]
    [64.2008, -149.4937, 34.0522, -118.2437], // Fairbanks to Los Angeles
    [64.2008, -149.4937, -15.7975, -47.8919], // Fairbanks to Brasilia
    [-15.7975, -47.8919, 38.7223, -9.1393],   // Brasilia to Lisbon
    [51.5074, -0.1278, 28.6139, 77.209],      // London to New Delhi
    [28.6139, 77.209, 43.1332, 131.9113],     // New Delhi to Vladivostok
    [28.6139, 77.209, -1.2921, 36.8219]       // New Delhi to Nairobi
  ];
  var WM_VB = { x: 0, y: 14, w: 800, h: 320 };
  var wmDots = null, wmEl = null;
  function wmX(lng) { return (lng + 180) * (800 / 360); }
  function wmY(lat) { return (90 - lat) * (400 / 180); }
  function wmInside(poly, x, y) {
    var c = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var a = poly[i], b = poly[j];
      if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  }
  function wmPrep(list) {
    return (list || []).map(function (p) {
      var x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      p.forEach(function (v) { x0 = Math.min(x0, v[0]); x1 = Math.max(x1, v[0]); y0 = Math.min(y0, v[1]); y1 = Math.max(y1, v[1]); });
      return { p: p, b: [x0, x1, y0, y1] };
    });
  }
  function wmHit(polys, x, y) {
    for (var i = 0; i < polys.length; i++) { var b = polys[i].b; if (x >= b[0] && x <= b[1] && y >= b[2] && y <= b[3] && wmInside(polys[i].p, x, y)) return true; }
    return false;
  }
  function wmLand() { // diagonal grid of land points [lng, lat], worked out once
    if (wmDots) return wmDots;
    var land = wmPrep(window.WORLD_LAND), water = wmPrep(window.WORLD_WATER), step = 2.6, out = [], row = 0;
    for (var lat = 84; lat > -60; lat -= step, row++) {
      for (var lng = -180 + (row % 2 ? step / 2 : 0); lng <= 180; lng += step) {
        if (wmHit(land, lng, lat) && !wmHit(water, lng, lat)) out.push([lng, lat]);
      }
    }
    wmDots = out;
    return out;
  }
  function wmDraw(cv) {
    var W = cv.clientWidth, H = cv.clientHeight;
    if (!W || !H) return;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    var ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    var k = Math.min(W / WM_VB.w, H / WM_VB.h), ox = (W - WM_VB.w * k) / 2, oy = (H - WM_VB.h * k) / 2;
    ctx.fillStyle = 'rgba(255,255,255,0.25)'; // dark version: white dots at 25%
    var r = Math.max(0.7, 2.6 * (800 / 360) * k * 0.2);
    wmLand().forEach(function (d) {
      ctx.beginPath();
      ctx.arc(ox + wmX(d[0]) * k, oy + (wmY(d[1]) - WM_VB.y) * k, r, 0, 6.2832);
      ctx.fill();
    });
  }
  function worldMapTile() {
    if (wmEl) return wmEl; // built once, so the arcs do not replay every refresh
    var NS = 'http://www.w3.org/2000/svg';
    var t = el('div', 'tile wmap');
    var wrap = el('div', 'wm-wrap');
    var cv = document.createElement('canvas'); cv.className = 'wm-cv';
    wrap.appendChild(cv);
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'wm-svg');
    svg.setAttribute('viewBox', WM_VB.x + ' ' + WM_VB.y + ' ' + WM_VB.w + ' ' + WM_VB.h);
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    var defs = document.createElementNS(NS, 'defs');
    var g = document.createElementNS(NS, 'linearGradient');
    g.setAttribute('id', 'wmGrad'); g.setAttribute('x1', '0%'); g.setAttribute('y1', '0%'); g.setAttribute('x2', '100%'); g.setAttribute('y2', '0%');
    [['0%', 0], ['5%', 1], ['95%', 1], ['100%', 0]].forEach(function (st) {
      var s = document.createElementNS(NS, 'stop');
      s.setAttribute('offset', st[0]); s.setAttribute('stop-color', WM_COLOR); s.setAttribute('stop-opacity', String(st[1]));
      g.appendChild(s);
    });
    defs.appendChild(g); svg.appendChild(defs);
    WM_ROUTES.forEach(function (rt, i) {
      var sx = wmX(rt[1]), sy = wmY(rt[0]), ex = wmX(rt[3]), ey = wmY(rt[2]);
      var p = document.createElementNS(NS, 'path');
      p.setAttribute('d', 'M ' + sx.toFixed(1) + ' ' + sy.toFixed(1) + ' Q ' + ((sx + ex) / 2).toFixed(1) + ' ' + (Math.min(sy, ey) - 50).toFixed(1) + ' ' + ex.toFixed(1) + ' ' + ey.toFixed(1));
      p.setAttribute('class', 'wm-line'); p.setAttribute('pathLength', '1'); p.setAttribute('stroke', 'url(#wmGrad)');
      p.style.setProperty('--i', String(i));
      svg.appendChild(p);
    });
    WM_ROUTES.forEach(function (rt) {
      [[rt[1], rt[0]], [rt[3], rt[2]]].forEach(function (pt) {
        var cx = wmX(pt[0]).toFixed(1), cy = wmY(pt[1]).toFixed(1);
        var dot = document.createElementNS(NS, 'circle');
        dot.setAttribute('cx', cx); dot.setAttribute('cy', cy); dot.setAttribute('r', '3'); dot.setAttribute('fill', WM_COLOR);
        var pulse = document.createElementNS(NS, 'circle');
        pulse.setAttribute('cx', cx); pulse.setAttribute('cy', cy); pulse.setAttribute('r', '3'); pulse.setAttribute('fill', WM_COLOR); pulse.setAttribute('class', 'wm-pulse');
        svg.appendChild(dot); svg.appendChild(pulse);
      });
    });
    wrap.appendChild(svg);
    t.appendChild(wrap);
    var redraw = function () { wmDraw(cv); };
    if (window.ResizeObserver) new ResizeObserver(redraw).observe(t); else setTimeout(redraw, 300);
    // draw the arcs the first time the tile is on screen, then keep them still
    var started = false;
    function go() {
      if (started) return; started = true;
      t.classList.add('go');
      setTimeout(function () { t.classList.remove('go'); t.classList.add('done'); }, 4800);
    }
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (es) { if (es[0].isIntersecting) { go(); io.disconnect(); } });
      io.observe(t);
    } else go();
    wmEl = t;
    return t;
  }

  // ---------- Agents: what each Claude agent says it is working on (reported through the connector) ----------
  var agentList = [], agentsAt = 0, AG_STALE = 30 * 60 * 1000;
  function agStatus(a) { return a.status === 'working' && Date.now() - a.updatedAt > AG_STALE ? 'idle' : a.status; }
  function agAgo(t) {
    var m = Math.floor((Date.now() - t) / 60000);
    return m < 1 ? 'just now' : m < 60 ? m + 'm ago' : m < 1440 ? Math.floor(m / 60) + 'h ago' : Math.floor(m / 1440) + 'd ago';
  }
  function agCounts() {
    var c = { working: 0, waiting: 0, done: 0, idle: 0 };
    agentList.forEach(function (a) { c[agStatus(a)]++; });
    return c;
  }
  function agRender() {
    var body = $('agBody'), c = agCounts();
    if (!body) return;
    body.textContent = '';
    $('agSub').textContent = agentList.length ? c.working + ' working · ' + c.waiting + ' waiting on you · ' + c.done + ' done' : 'Agents working for you';
    if (!agentList.length) {
      body.appendChild(el('div', 'ag-empty', getPin() ? 'No agents have reported in yet.' : 'Enter your PIN on the Lights tab to see your agents.'));
    }
    [['waiting', 'Needs you'], ['working', 'Working now'], ['idle', 'Quiet for a while'], ['done', 'Finished']].forEach(function (g) {
      var rows = agentList.filter(function (a) { return agStatus(a) === g[0]; });
      if (!rows.length) return;
      body.appendChild(el('div', 'ag-h', g[1]));
      rows.forEach(function (a) {
        var card = el('button', 'ag-card');
        card.type = 'button';
        var top = el('div', 'ag-top');
        top.appendChild(el('i', 'ag-dot ' + g[0]));
        top.appendChild(el('div', 'ag-name', a.name));
        top.appendChild(el('div', 'ag-when', agAgo(a.updatedAt)));
        card.appendChild(top);
        if (a.task) card.appendChild(el('div', 'ag-task', a.task));
        if (a.note) card.appendChild(el('div', 'ag-note', a.note));
        card.addEventListener('click', function () {
          if (!window.confirm('Remove "' + a.name + '" from the list?')) return;
          agentList = agentList.filter(function (x) { return x.name !== a.name; });
          agRender(); renderQuick();
          api('/api/agents?name=' + encodeURIComponent(a.name), { method: 'DELETE' });
        });
        body.appendChild(card);
      });
    });
    if (getPin()) body.appendChild(el('div', 'ag-hint', 'Agents show up here when they report in. In a Claude chat or project, add: "Use the dashboard report_agent tool when you start, need me, and finish a task."'));
  }
  async function loadAgents() {
    if (!getPin() || (faceOn() && !memPin)) return;
    agentsAt = Date.now();
    var r = await api('/api/agents');
    if (r.status === 200 && r.data && Array.isArray(r.data.agents)) {
      var sig = JSON.stringify(r.data.agents);
      var changed = sig !== JSON.stringify(agentList);
      agentList = r.data.agents;
      if ($('view-projects').classList.contains('active')) agRender();
      if (changed) renderQuick();
    }
  }
  setInterval(function () { if (!document.hidden && $('view-projects').classList.contains('active')) loadAgents(); }, 15000);

  // ---------- BajaMotors: cars in the pipeline (updated by telling Claude; the app only shows them) ----------
  var carsData = null, carsAt = 0, CUR_KEY = 'claude-usage-cur';
  var BM_STAGES = [['repairing', 'Repairing', '#ff8a5c'], ['listed', 'For sale', '#ffcc1a'], ['bought', 'Bought', '#a7d9f3'], ['watching', 'Watching', '#9a9a9f'], ['sold', 'Sold', '#2fd158']];
  function curNow() { try { return localStorage.getItem(CUR_KEY) === 'MXN' ? 'MXN' : 'USD'; } catch (e) { return 'USD'; } }
  function curSet(c) { try { localStorage.setItem(CUR_KEY, c); } catch (e) {} }
  function bmRate() { return carsData && carsData.rate && carsData.rate.mxnPerUsd > 0 ? carsData.rate.mxnPerUsd : 18; }
  function bmMoney(usd, signed, short) {
    var mx = curNow() === 'MXN', v = (usd || 0) * (mx ? bmRate() : 1), n = Math.round(Math.abs(v));
    var txt = short && n >= 10000 ? (Math.round(n / 100) / 10) + 'k' : n.toLocaleString('en-US');
    return (n && v < 0 ? '-' : signed && n ? '+' : '') + (mx ? 'MX$' : '$') + txt;
  }
  function bmTotals() {
    var cars = carsData ? carsData.cars : [], out = 0, inn = 0;
    cars.forEach(function (c) { if (c.stage !== 'watching') out += c.costUsd || 0; if (c.stage === 'sold') inn += c.soldUsd || 0; });
    return { out: out, inn: inn, total: cars.length };
  }
  function bmSwitch(compact) {
    if (compact) { // one small button on the Home tile: shows the current currency, tap flips it
      var one = el('button', 'bm-flip', curNow() + ' \u21c4'); one.type = 'button'; one.setAttribute('aria-label', 'Switch currency, now ' + curNow());
      one.addEventListener('click', function (e) { e.stopPropagation(); curSet(curNow() === 'USD' ? 'MXN' : 'USD'); renderQuick(); if ($('carSheet').classList.contains('open')) carsRender(); });
      return one;
    }
    var w = el('div', 'bm-cur'); w.setAttribute('role', 'group'); w.setAttribute('aria-label', 'Currency');
    ['USD', 'MXN'].forEach(function (c) {
      var b = el('button', curNow() === c ? 'on' : '', c); b.type = 'button';
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        if (curNow() === c) return;
        curSet(c); renderQuick(); if ($('carSheet').classList.contains('open')) carsRender();
      });
      w.appendChild(b);
    });
    return w;
  }
  function carsRender() {
    var body = $('carBody'), d = carsData;
    if (!body) return;
    body.textContent = '';
    var head = $('carCurBox'); head.textContent = ''; head.appendChild(bmSwitch());
    if (!d || !d.cars.length) {
      body.appendChild(el('div', 'ag-empty', getPin() ? 'No cars yet. Tell Claude, for example: "I bought a 2018 Honda Civic for $4,200." It will add it here.' : 'Enter your PIN on the Lights tab to see your cars.'));
    } else {
      var t = bmTotals(), s = d.summary;
      var stats = el('div', 'bm-stats');
      [['Money out', bmMoney(t.out), ''], ['Money in', bmMoney(t.inn), ''], ['Profit', bmMoney(s.realizedUsd, true), s.realizedUsd < 0 ? 'neg' : s.realizedUsd > 0 ? 'pos' : '']].forEach(function (x) {
        var b = el('div', 'bm-stat ' + x[2]); b.appendChild(el('span', 'bm-sl', x[0])); b.appendChild(el('b', '', x[1])); stats.appendChild(b);
      });
      body.appendChild(stats);
      if (s.active && s.expectedUsd) body.appendChild(el('div', 'bm-exp', 'If the ' + s.active + ' car' + (s.active > 1 ? 's' : '') + ' in progress sell' + (s.active > 1 ? '' : 's') + ' at asking: ' + bmMoney(s.expectedUsd, true)));
      BM_STAGES.forEach(function (g) {
        var rows = d.cars.filter(function (c) { return c.stage === g[0]; });
        if (!rows.length) return;
        body.appendChild(el('div', 'ag-h', g[1] + ' · ' + rows.length));
        rows.forEach(function (c) {
          var card = el('button', 'bm-card'); card.type = 'button';
          var top = el('div', 'ag-top');
          var dot = el('i', 'ag-dot'); dot.style.background = g[2]; top.appendChild(dot);
          top.appendChild(el('div', 'ag-name', c.name));
          var days = Math.max(0, Math.floor((Date.now() - (c.stageAt || Date.now())) / 86400000));
          top.appendChild(el('div', 'ag-when', days < 1 ? 'today' : days + 'd'));
          card.appendChild(top);
          var bits = [];
          if (c.buyUsd) bits.push('Bought ' + bmMoney(c.buyUsd));
          if (c.repairUsd) bits.push('Repairs ' + bmMoney(c.repairUsd));
          if (c.otherUsd) bits.push('Other ' + bmMoney(c.otherUsd));
          if (bits.length) card.appendChild(el('div', 'bm-line', bits.join(' · ') + ' · Total ' + bmMoney(c.costUsd)));
          if (c.stage === 'sold' && c.soldUsd != null) {
            var p = c.soldUsd - (c.costUsd || 0);
            card.appendChild(el('div', 'bm-line', 'Sold ' + bmMoney(c.soldUsd)));
            card.appendChild(el('div', 'bm-profit ' + (p < 0 ? 'neg' : 'pos'), 'Profit ' + bmMoney(p, true)));
          } else if (c.askUsd != null) {
            var e = c.askUsd - (c.costUsd || 0);
            card.appendChild(el('div', 'bm-line', 'Asking ' + bmMoney(c.askUsd)));
            card.appendChild(el('div', 'bm-profit ' + (e < 0 ? 'neg' : 'pos'), 'Expected ' + bmMoney(e, true)));
          }
          if (c.notes) card.appendChild(el('div', 'ag-note', c.notes));
          card.addEventListener('click', function () {
            if (!window.confirm('Remove "' + c.name + '" from the list?')) return;
            carsData.cars = carsData.cars.filter(function (x) { return x.id !== c.id; });
            carsRender(); renderQuick();
            api('/api/cars?id=' + encodeURIComponent(c.id), { method: 'DELETE' }).then(function () { loadCars(true); });
          });
          body.appendChild(card);
        });
      });
    }
    if (d && d.rate) {
      var est = d.rate.source === 'fallback' || !d.rate.at;
      body.appendChild(el('div', 'ag-hint', est ? '1 USD ≈ ' + bmRate() + ' MXN (estimate, could not reach the exchange rate service)' : '1 USD = ' + d.rate.mxnPerUsd.toFixed(2) + ' MXN · ' + new Date(d.rate.at).toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric' }) + '. Pesos you tell Claude about are converted at the rate of that day.'));
    }
  }
  async function loadCars(force) {
    if (!getPin() || (faceOn() && !memPin)) return;
    if (!force && Date.now() - carsAt < 20000) return;
    carsAt = Date.now();
    var r = await api('/api/cars');
    if (r.status === 200 && r.data && Array.isArray(r.data.cars)) {
      var sig = JSON.stringify(r.data);
      var changed = sig !== JSON.stringify(carsData);
      carsData = r.data;
      if (changed) { renderQuick(); if ($('carSheet').classList.contains('open')) carsRender(); }
    }
  }
  function openCars() {
    carsRender();
    $('scrim').classList.add('open');
    $('carSheet').classList.add('open');
    loadCars(true);
  }
  function closeCars() {
    $('scrim').classList.remove('open');
    $('carSheet').classList.remove('open');
  }
  $('carDone').addEventListener('click', closeCars);
  setInterval(function () { if (!document.hidden && $('carSheet').classList.contains('open')) loadCars(true); }, 30000);

  // ---------- Gradient frame (original code, same look as Aceternity "Background Gradient") ----------
  // An animated gradient ring and soft glow around a card. state: 'good' (teal and blue), 'warn' (yellow and orange), 'bad' (red)
  function gradFrame(inner, state, wide) {
    var w = el('div', 'bgg st-' + state + (wide ? ' wide' : ''));
    w.appendChild(inner);
    return w;
  }
  function stateByLimits(v, warnAt, badAt) { return v >= badAt ? 'bad' : v >= warnAt ? 'warn' : 'good'; }

  // ---------- Loader One: three bouncing dots ----------
  function loaderOne() {
    var l = el('div', 'loader1');
    l.setAttribute('role', 'status'); l.setAttribute('aria-label', 'Loading');
    for (var i = 0; i < 3; i++) l.appendChild(document.createElement('i'));
    return l;
  }
  function loadingNote(text) {
    var n = tile('wide tile-note loading');
    n.appendChild(loaderOne());
    n.appendChild(el('div', 'ld-t', text));
    return n;
  }

  function tile(cls, onTap) {
    var t = el('div', 'tile ' + (cls || ''));
    if (onTap) t.addEventListener('click', onTap);
    return t;
  }

  // Next on/off change across enabled schedules, worked out in the schedule time zone
  function nextChange() {
    var p = new Intl.DateTimeFormat('en-CA', { timeZone: scheduleTz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date());
    var g = function (t) { return Number(p.filter(function (x) { return x.type === t; })[0].value); };
    var now = g('hour') * 60 + g('minute'), best = null;
    Object.keys(schedules).forEach(function (id) {
      var sc = schedules[id];
      if (!sc || !sc.enabled) return;
      [['from', 'on'], ['to', 'off']].forEach(function (e) {
        var t = Number(sc[e[0]].slice(0, 2)) * 60 + Number(sc[e[0]].slice(3));
        var inMin = (t - now + 1440) % 1440 || 1440;
        if (!best || inMin < best.inMin) best = { id: id, edge: e[1], hm: sc[e[0]], inMin: inMin };
      });
    });
    return best;
  }

  /* Home widgets you can switch on/off from the "+" tile. Hidden ones are remembered in this browser. */
  var WID_KEY = 'claude-usage-widgets';
  var hiddenW = {};
  try { hiddenW = JSON.parse(localStorage.getItem(WID_KEY) || '{}') || {}; } catch (e) { hiddenW = {}; }
  function saveHidden() { try { localStorage.setItem(WID_KEY, JSON.stringify(hiddenW)); } catch (e) {} }
  var TBA = ['tba1', 'tba2', 'tba3'];
  // Order of the top bar (chips only). Saved in this browser.
  var CHIP_KEY = 'claude-usage-chiporder';
  var chipOrder = [];
  try { chipOrder = JSON.parse(localStorage.getItem(CHIP_KEY) || '[]') || []; } catch (e) { chipOrder = []; }
  function sortChips(chips) { // chips: widget objects with zone 'chip'; unknown ones keep their default place at the end
    var rank = function (w, i) { var k = chipOrder.indexOf(w.id); return k < 0 ? 1000 + i : k; };
    return chips.map(function (w, i) { return [rank(w, i), w]; }).sort(function (a, b) { return a[0] - b[0]; }).map(function (x) { return x[1]; });
  }
  function moveChip(id, dir) {
    var ids = sortChips(widgetList().filter(function (w) { return w.zone === 'chip'; })).map(function (w) { return w.id; });
    var i = ids.indexOf(id), j = i + dir;
    if (i < 0 || j < 0 || j >= ids.length) return;
    ids.splice(j, 0, ids.splice(i, 1)[0]);
    chipOrder = ids;
    try { localStorage.setItem(CHIP_KEY, JSON.stringify(chipOrder)); } catch (e) {}
  }

  function openLight(id) { selId = id; try { localStorage.setItem(SEL_KEY, selId); } catch (e) {} goTab('lights'); }

  // Every Home widget: { id, name (for the picker), build() -> tile }
  function ringArt(pct, label, color) {
    var NS = 'http://www.w3.org/2000/svg';
    var w = el('div', 'ring-wrap');
    var svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 100 100');
    var C = 2 * Math.PI * 40;
    var tr = document.createElementNS(NS, 'circle'); tr.setAttribute('class', 'rt'); tr.setAttribute('cx', '50'); tr.setAttribute('cy', '50'); tr.setAttribute('r', '40');
    var pr = document.createElementNS(NS, 'circle'); pr.setAttribute('class', 'rp'); pr.setAttribute('cx', '50'); pr.setAttribute('cy', '50'); pr.setAttribute('r', '40');
    pr.setAttribute('stroke', color);
    pr.setAttribute('stroke-dasharray', C.toFixed(1));
    pr.setAttribute('stroke-dashoffset', (C * (1 - Math.max(0, Math.min(100, pct)) / 100)).toFixed(1));
    svg.appendChild(tr); svg.appendChild(pr); w.appendChild(svg);
    w.appendChild(el('div', 'rv', label));
    return w;
  }

  // Small stroke icons (fixed strings, no data inside)
  var UI_ICONS = {
    bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
    gauge: '<path d="M4 16a8 8 0 1 1 16 0"/><path d="M12 16l4-5"/>',
    dollar: '<path d="M12 3v18M16 7.5C15 6.5 13.700 6 12 6c-2.200 0-4 1.100-4 3s1.800 2.600 4 3 4 1.100 4 3-1.800 3-4 3c-1.700 0-3.200-.6-4.200-1.700"/>',
    server: '<path d="M4 5h16v6H4zM4 13h16v6H4z"/><path d="M8 8h.01M8 16h.01"/>',
    chat: '<path d="M4 5h16v11H9l-5 4z"/>',
    power: '<path d="M12 3v8"/><path d="M7.500 6.500a7 7 0 1 0 9 0"/>',
    sun: '<circle cx="12" cy="12" r="3.500"/><path d="M12 2.500v2M12 19.500v2M2.500 12h2M19.500 12h2M5.300 5.300l1.400 1.400M17.300 17.300l1.400 1.400M5.300 18.700l1.400-1.400M17.300 6.700l1.400-1.400"/>',
    camoff: '<path d="M3 7h11v10H3zM14 11l6-3v8l-6-3"/><path d="M3 3l18 18"/>',
  };
  function uiIcon(name, cls) {
    var s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('class', cls || 'ic');
    s.innerHTML = UI_ICONS[name];
    return s;
  }

  function chip(icon, name, sub, state, onTap, dot, onIcon, iconLabel) {
    var c = el('div', 'chip' + (state ? ' ' + state : ''));
    if (dot) { var hd = el('i', 'hd ' + dot); hd.setAttribute('aria-hidden', 'true'); c.appendChild(hd); }
    c.addEventListener('click', onTap);
    var ci = el('div', 'ci'); ci.appendChild(uiIcon(icon));
    if (onIcon) { // the circle is its own button: tapping it does this instead of opening the page
      ci.classList.add('act');
      ci.setAttribute('role', 'button');
      ci.setAttribute('aria-label', iconLabel || name);
      ci.addEventListener('click', function (e) { e.stopPropagation(); onIcon(); });
    }
    c.appendChild(ci);
    var tx = el('div');
    tx.appendChild(el('div', 'cn', name));
    tx.appendChild(el('div', 'cq', sub));
    c.appendChild(tx);
    return c;
  }

  // Brightness slider inside a light tile. Drag to set; the change is sent when the finger lifts.
  function lightSlider(l) {
    var shown = l.on ? (l.brightness != null ? l.brightness : 100) : 0;
    var track = el('div', 'lt-sl' + (l.on ? '' : ' off'));
    var fill = el('div', 'lt-fill' + (l.on ? '' : ' off'));
    fill.style.width = shown + '%';
    var pill = el('span', 'lt-pill', shown + '%');
    fill.appendChild(pill);
    track.appendChild(fill);
    track.appendChild(uiIcon('sun', 'lt-sun'));
    var drag = false, cur = shown;
    function fromX(e) {
      var r = track.getBoundingClientRect();
      cur = Math.round(Math.max(1, Math.min(100, (e.clientX - r.left) / r.width * 100)));
      fill.classList.remove('off'); track.classList.remove('off');
      fill.style.width = cur + '%';
      pill.textContent = cur + '%';
    }
    track.addEventListener('pointerdown', function (e) { drag = true; try { track.setPointerCapture(e.pointerId); } catch (x) {} fromX(e); });
    track.addEventListener('pointermove', function (e) { if (drag) fromX(e); });
    track.addEventListener('pointerup', function () { if (!drag) return; drag = false; setLight(l.id, { on: true, brightness: cur }); });
    track.addEventListener('pointercancel', function () { if (!drag) return; drag = false; renderQuick(); });
    track.addEventListener('click', function (e) { e.stopPropagation(); });
    return track;
  }

  function widgetList() {
    var list = [];
    var onN = lights.filter(function (l) { return l.on && l.available; }).length;

    // ----- chips (zone 'chip'): tap to jump to the page -----
    list.push({ id: 'all', zone: 'chip', name: 'Lights summary', build: function () {
      return chip('bulb', 'Lights', onN + ' of ' + lights.length + ' on', onN > 0 ? 'on' : '', function () { goTab('lights'); }, lights.length ? (onN > 0 ? 'ok' : 'off') : '', toggleAllFromHome, 'Switch all lights on or off');
    } });
    list.push({ id: 'usage', zone: 'chip', name: 'Claude usage', build: function () {
      var s = effective(state.sessionPct, state.sessionResetAt), w = effective(state.weeklyPct, state.weeklyResetAt);
      return chip('gauge', 'Claude', Math.round(s.pct) + '% · week ' + Math.round(w.pct) + '%', Math.max(s.pct, w.pct) >= ALERT_AT ? 'hot' : '', openSheet);
    } });
    list.push({ id: 'railway', zone: 'chip', name: 'Railway spend', build: function () {
      var r = lastServer && lastServer.railway;
      return chip('dollar', 'Railway', r ? money(r.used) + ' of $' + r.included : 'Tap to open', r && r.used / r.included * 100 >= ALERT_AT ? 'hot' : '', function () { goTab('stats'); });
    } });
    list.push({ id: 'server', zone: 'chip', name: 'Server', build: function () {
      var sub = lastServer ? (lastServer.errors > 0 ? lastServer.errors + (lastServer.errors === 1 ? ' error' : ' errors') : 'Healthy · ' + dur(lastServer.uptimeSec)) : 'Tap to open';
      if (srvPing && srvPing.state === 'off') sub = 'Offline';
      return chip('server', 'Server', sub, lastServer && lastServer.errors > 0 ? 'hot' : '', function () { goTab('stats'); }, srvPing ? srvPing.state : '');
    } });
    list.push({ id: 'clog', zone: 'chip', name: 'Claude log', build: function () {
      return chip('chat', 'Claude log', lastLog ? lastLog.total + (lastLog.total === 1 ? ' entry' : ' entries') : 'Tap to open', '', function () { goTab('stats'); });
    } });

    // ----- favorites (zone 'fav') -----
    list.push({ id: 'weather', zone: 'fav', name: 'Weather', build: function () {
      var d = lastWeather, heat = heatNow(), sv = wxSeverity();
      var t = tile('fv wxd', openWeather);
      if (!(d && d.current)) {
        dotGlow(t, 0);
        t.appendChild(el('div', 'tl', 'Weather'));
        if (getPin()) t.appendChild(loaderOne()); else t.appendChild(el('div', 'tt', 'Tap to open'));
        return t;
      }
      dotGlow(t, sv ? sv.level : 0);
      var ic = wxIcon(d.current.code, d.current.isDay, 'fv-ic');
      t.appendChild(ic);
      t.appendChild(el('div', 'tl', d.place));
      var b = el('div');
      b.appendChild(el('div', 'fv-t', tdeg(d.current.temp)));
      var f = d.daily && d.daily[0];
      var sub = heat && heat.hot && heat.at ? 'Feels ' + tdeg(heat.peak) + ' at ' + h12(heat.at) : wxKind(d.current.code)[0] + (f ? ' · H ' + tdeg(f.max) : '');
      b.appendChild(el('div', 'ts', sub));
      t.appendChild(b);
      return t;
    } });
    list.push({ id: 'health', zone: 'fav', name: 'Apple Watch steps', build: function () {
      var t = tile('fv purple rg', function () { goTab('stats'); });
      var h = healthToday();
      // dots at 50% with no activity, rising to full brightness as steps reach the goal
      dotGlow(t, [190, 90, 255], { intensity: 0.5 + 0.5 * Math.min(1, (h && h.steps != null ? h.steps : 0) / STEP_GOAL) });
      var b = el('div');
      b.appendChild(el('div', 'tl', 'Today'));
      b.appendChild(el('div', 'tt', 'Steps'));
      t.appendChild(b);
      t.appendChild(el('div', 'ts', h && h.steps != null ? 'of ' + nfmt(STEP_GOAL) + ' steps' : (lastHealth ? 'No data yet' : 'Tap to open')));
      var pct = h && h.steps != null ? h.steps / STEP_GOAL * 100 : 0;
      t.appendChild(ringArt(pct, h && h.steps != null ? nfmt(h.steps) : '–', '#ffffff'));
      return t;
    } });
    list.push({ id: 'agents', zone: 'fav', name: 'Agents', build: function () {
      var c = agCounts(), live = c.working + c.waiting, total = agentList.length;
      var t = tile('fv purple rg ag-pill', function () { goTab('projects'); });
      dotGlow(t, c.waiting ? [255, 140, 30] : c.working ? [47, 209, 88] : [150, 150, 160], { intensity: total ? 0.5 + 0.5 * Math.min(1, live / Math.max(1, total)) : 0.35 });
      t.appendChild(ringArt(total ? c.working / total * 100 : 0, String(c.working), '#ffffff'));
      var b = el('div', 'ag-pt');
      b.appendChild(el('div', 'tt', 'Agents'));
      b.appendChild(el('div', 'ts', total ? c.working + ' working' + (c.waiting ? ' \u00b7 ' + c.waiting + ' waiting on you' : '') + (c.done ? ' \u00b7 ' + c.done + ' done' : '') : (getPin() ? 'None reporting' : 'Tap to open')));
      t.appendChild(b);
      return t;
    } });
    list.push({ id: 'cars', zone: 'fav', name: 'BajaMotors', build: function () {
      var d = carsData, s = d && d.summary, total = d ? d.cars.length : 0, active = s ? s.active : 0, sold = s ? s.counts.sold : 0;
      var t = tile('fv blue rg ag-pill bm-pill', function () { openCars(); });
      dotGlow(t, !total ? [150, 150, 160] : s.realizedUsd < 0 ? [255, 90, 70] : [97, 160, 245], { intensity: total ? 0.55 : 0.35 });
      t.appendChild(ringArt(total ? sold / total * 100 : 0, String(active), '#ffffff'));
      var b = el('div', 'ag-pt');
      b.appendChild(el('div', 'tt', 'BajaMotors'));
      var sub = !getPin() ? 'Tap to open' : !d ? 'Loading…' : !total ? 'No cars yet · tell Claude' : active + ' active' + (sold ? ' · ' + bmMoney(s.realizedUsd, true, true) : s.tiedUsd ? ' · ' + bmMoney(s.tiedUsd, false, true) : '');
      b.appendChild(el('div', 'ts', sub));
      t.appendChild(b);
      t.appendChild(bmSwitch(true));
      return t;
    } });
    list.push({ id: 'map', zone: 'fav', name: 'World map', build: function () { return worldMapTile(); } });

    // ----- lights (zone 'lights'): power button and brightness slider -----
    lights.forEach(function (l) {
      list.push({ id: 'light:' + l.id, zone: 'lights', name: l.name, build: function () {
        var t = tile('lt' + (l.available ? '' : ' off'), function () { openLight(l.id); });
        var top = el('div', 'lt-top');
        var nb = el('div');
        nb.appendChild(el('div', 'lt-n', l.name));
        nb.appendChild(el('div', 'ts', l.available && l.canDim ? (l.on ? 'On' : 'Off') : subText(l)));
        top.appendChild(nb);
        var pw = el('button', 'lt-pw' + (l.on && l.available ? ' on' : ''));
        pw.type = 'button'; pw.disabled = !l.available;
        pw.setAttribute('aria-label', l.name + ' power');
        pw.appendChild(uiIcon('power'));
        pw.addEventListener('click', function (e) { e.stopPropagation(); setLight(l.id, { on: !l.on }); });
        top.appendChild(pw);
        t.appendChild(top);
        if (l.available && l.canDim) t.appendChild(lightSlider(l));
        return t;
      } });
    });

    // ----- more (zone 'more') -----
    var nx = nextChange();
    list.push({ id: 'next', zone: 'more', name: 'Next schedule', build: function () {
      var lt = nx && lights.filter(function (x) { return x.id === nx.id; })[0];
      var t = tile('cp', function () { if (nx) openLight(nx.id); else goTab('lights'); });
      var sb = el('div');
      sb.appendChild(el('div', 'tl', 'Next schedule'));
      sb.appendChild(el('div', 'tt', nx ? displayName(nx.id, lt && lt.name) + ' ' + nx.edge : 'None set'));
      t.appendChild(sb);
      var sv = el('div');
      if (nx) { sv.appendChild(el('div', 'tv', fmt12(nx.hm))); sv.appendChild(el('div', 'ts', 'in ' + inDur(nx.inMin))); }
      else sv.appendChild(el('div', 'ts', 'Set one on the Lights tab'));
      t.appendChild(sv);
      return t;
    } });
    list.push({ id: 'hours', zone: 'more', name: 'Lights on today', build: function () {
      var t = tile('cp', function () { goTab('stats'); });
      var b = el('div');
      b.appendChild(el('div', 'tl', 'Today'));
      b.appendChild(el('div', 'tt', 'Lights on'));
      t.appendChild(b);
      var v = el('div');
      var tot = lastServer && lastServer.onSec ? Object.keys(lastServer.onSec).reduce(function (a, k) { return a + lastServer.onSec[k]; }, 0) : null;
      v.appendChild(el('div', 'tv', tot == null ? '–' : dur(tot)));
      v.appendChild(el('div', 'ts', 'all lights added up'));
      t.appendChild(v);
      return t;
    } });
    TBA.forEach(function (id, i) {
      list.push({ id: id, zone: 'more', name: 'To be added ' + (i + 1), build: function () {
        var t = tile('tba');
        t.appendChild(el('div', 'tl', 'To be added'));
        return t;
      } });
    });
    return list;
  }

  /* ---- Layout: where each widget sits. The top row of chips keeps its own order; the three grids
     (Favorites, Lights, More) can swap widgets freely. Saved in this browser. Rearranged on screen by homeedit.js. ---- */
  var LAYOUT_KEY = 'claude-usage-layout';
  var GRID_ZONES = ['fav', 'lights', 'more'];
  var layout = {};
  try { layout = JSON.parse(localStorage.getItem(LAYOUT_KEY) || '{}') || {}; } catch (e) { layout = {}; }
  function saveLayout() { try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout)); } catch (e) {} }
  function placed(ws) { // visible widgets in default order -> { chip, fav, lights, more } with the saved order applied
    var out = { chip: [], fav: [], lights: [], more: [] }, at = {}, grid = [];
    GRID_ZONES.forEach(function (z) { (layout[z] || []).forEach(function (id, i) { if (!at[id]) at[id] = { z: z, i: i }; }); });
    ws.forEach(function (w, n) {
      if (w.zone === 'chip') { out.chip.push(w); return; }
      var p = at[w.id];
      grid.push({ w: w, z: p ? p.z : w.zone, k: p ? p.i : 1000 + n }); // widgets without a saved place go last in their own section
    });
    grid.sort(function (x, y) { return x.k - y.k; });
    grid.forEach(function (g) { out[g.z].push(g.w); });
    out.chip = sortChips(out.chip);
    return out;
  }
  var editing = false;
  function saveFromScreen(o) { // o: { chip, fav, lights, more } = widget ids in the order they are on screen
    var seen = {};
    GRID_ZONES.forEach(function (z) { (o[z] || []).forEach(function (id) { seen[id] = 1; }); });
    GRID_ZONES.forEach(function (z) { layout[z] = (o[z] || []).concat((layout[z] || []).filter(function (id) { return !seen[id]; })); }); // hidden widgets keep a spot
    saveLayout();
    if (o.chip) {
      var s = {}; o.chip.forEach(function (id) { s[id] = 1; });
      chipOrder = o.chip.concat(chipOrder.filter(function (id) { return !s[id]; }));
      try { localStorage.setItem(CHIP_KEY, JSON.stringify(chipOrder)); } catch (e) {}
    }
  }
  window.dashEdit = {
    on: function () { return editing; },
    start: function () { editing = true; document.documentElement.classList.add('home-edit'); },
    end: function () { editing = false; document.documentElement.classList.remove('home-edit'); drawQuick(); },
    redraw: function () { drawQuick(); },
    save: saveFromScreen,
    hide: function (id) { hiddenW[id] = true; saveHidden(); },
    reset: function () { layout = {}; saveLayout(); chipOrder = []; try { localStorage.removeItem(CHIP_KEY); } catch (e) {} drawQuick(); },
    openWidgets: function () { openWidgets(); }
  };

  function renderQuick() { if (editing) return; drawQuick(); } // while rearranging, the screen is left alone
  function drawQuick() {
    quickTiles.textContent = '';
    if (!lights.length) {
      var n = el('div', 'tiles');
      var note;
      if (getPin()) note = loadingNote('Loading your lights…');
      else { note = tile('wide tile-note'); note.textContent = 'Open the Lights tab once and enter your PIN. Your lights will show up here for quick access.'; }
      n.appendChild(note);
      quickTiles.appendChild(n);
      return;
    }
    var ws = widgetList().filter(function (w) { return !hiddenW[w.id]; });
    var P = placed(ws);
    var mark = function (w) { var t = w.build(); t.dataset.wid = w.id; return t; };
    var grid = function (z) {
      var g = el('div', 'tiles');
      g.dataset.zone = z;
      P[z].forEach(function (w) { g.appendChild(mark(w)); });
      return g;
    };
    // Every section is always there; empty ones stay hidden until you rearrange, so a widget can be dropped into them.
    if (P.chip.length) {
      var cr = el('div', 'chips');
      cr.dataset.zone = 'chip';
      P.chip.forEach(function (w) { cr.appendChild(mark(w)); });
      quickTiles.appendChild(cr);
    }
    quickTiles.appendChild(el('h2', 'h2' + (P.fav.length ? '' : ' zempty'), 'Favorites'));
    quickTiles.appendChild(grid('fav'));
    var sec = el('div', 'sec' + (P.lights.length ? '' : ' zempty'));
    sec.appendChild(el('h2', 'h2', 'Lights'));
    var onNow = lights.some(function (l) { return l.on && l.available; });
    var all = el('button', 'sec-pill', onNow ? 'All off' : 'All on');
    all.type = 'button';
    all.addEventListener('click', function () { setAll(!onNow); });
    sec.appendChild(all);
    quickTiles.appendChild(sec);
    quickTiles.appendChild(grid('lights'));
    var add = tile('addw', openWidgets);
    add.dataset.fixed = '1';
    add.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>';
    add.appendChild(el('span', '', 'Edit widgets'));
    quickTiles.appendChild(el('h2', 'h2' + (P.more.length ? '' : ' zempty'), 'More'));
    var mg = grid('more');
    mg.appendChild(add); // sits in the next free cell, right after the last More tile
    if (!P.more.length) mg.classList.add('add-only');
    quickTiles.appendChild(mg);
    quickTiles.querySelectorAll('.tiles').forEach(function (g) { // drop target text, shown only while rearranging an empty section
      if (!g.querySelector('[data-wid]')) g.insertBefore(el('div', 'drop-hint', 'Drop widgets here'), g.firstChild);
    });
    if (editing && window.dashEditDecorate) window.dashEditDecorate();
  }

  function openWidgets() {
    var box = $('wsList');
    box.textContent = '';
    var all = widgetList();
    var chipRows = sortChips(all.filter(function (w) { return w.zone === 'chip'; }));
    var rows = chipRows.concat(all.filter(function (w) { return w.zone !== 'chip'; }));
    rows.forEach(function (w) {
      var row = el('div', 'wrow');
      row.appendChild(el('span', 'wn', w.name));
      if (w.zone === 'chip') {
        var pos = chipRows.indexOf(w);
        var mv = el('span', 'wmv');
        [['\u2191', -1, 'Move earlier'], ['\u2193', 1, 'Move later']].forEach(function (x) {
          var b = el('button', '', x[0]); b.type = 'button'; b.setAttribute('aria-label', x[2] + ': ' + w.name);
          if ((x[1] < 0 && pos === 0) || (x[1] > 0 && pos === chipRows.length - 1)) b.disabled = true;
          b.addEventListener('click', function () { moveChip(w.id, x[1]); renderQuick(); openWidgets(); });
          mv.appendChild(b);
        });
        row.appendChild(mv);
      }
      var sw = el('button', 'wsw');
      sw.type = 'button';
      sw.setAttribute('role', 'switch');
      sw.setAttribute('aria-label', w.name);
      sw.setAttribute('aria-checked', hiddenW[w.id] ? 'false' : 'true');
      sw.addEventListener('click', function () {
        if (hiddenW[w.id]) delete hiddenW[w.id]; else hiddenW[w.id] = true;
        saveHidden();
        sw.setAttribute('aria-checked', hiddenW[w.id] ? 'false' : 'true');
        renderQuick();
      });
      row.appendChild(sw);
      box.appendChild(row);
    });
    $('scrim').classList.add('open');
    $('widgetSheet').classList.add('open');
  }
  function closeWidgets() {
    $('scrim').classList.remove('open');
    $('widgetSheet').classList.remove('open');
    if (editing) drawQuick(); // widgets switched on or off in the sheet
  }
  $('wsDone').addEventListener('click', closeWidgets);

  var serverAt = 0;
  async function refreshQuick() {
    if (!getPin()) { renderQuick(); return; }
    if (Date.now() - agentsAt > 30000) loadAgents();
    loadCars();
    if (Date.now() - serverAt > 2 * 60 * 1000 && !(faceOn() && !memPin)) { serverAt = Date.now(); loadServer(); } // Railway and Server chips need this, not only the Stats tab
    var r = await api('/api/lights');
    if (r.status === 200) {
      lights = (r.data.lights || []).map(applyName);
      await loadSchedules();
      renderLights();
    } else if (r.status === 401) { setPin(''); renderQuick(); }
    else if (!lights.length) {
      quickTiles.textContent = '';
      var n = tile('wide tile-note');
      n.textContent = r.status === 409 ? 'Hubspace needs a login code. Open the Lights tab to enter it.' : (r.data.error || 'Could not load your lights.');
      quickTiles.appendChild(n);
    }
  }

  function money(n) { return '$' + (n < 10 ? n.toFixed(2) : n.toFixed(1)); }
  function railSub(r) {
    if (r.source === 'railway') return 'of $' + r.included + ' included' + (r.daysLeft != null ? ' · ' + r.daysLeft + (r.daysLeft === 1 ? ' day' : ' days') + ' left' : '');
    return 'server estimate · not the bill';
  }

  function barRow(label, pct) {
    var b = el('div', 'bar');
    var row = el('div', 'row');
    row.appendChild(el('span', '', label));
    row.appendChild(el('span', 'num', Math.round(pct) + '%'));
    b.appendChild(row);
    var trk = el('div', 'trk');
    var i = el('i', pct >= ALERT_AT ? 'hot' : '');
    i.style.width = Math.max(0, Math.min(100, pct)) + '%';
    trk.appendChild(i);
    b.appendChild(trk);
    return b;
  }
  function statTile(label, value, sub, slow, level) {
    var t = tile('sm');
    if (level != null) dotGlow(t, level, { gap: 10, radius: 1.5 });
    t.appendChild(el('div', 'tl', label));
    var v = el('div');
    v.appendChild(el('div', 'tv' + (slow ? ' slow' : ''), value));
    if (sub) v.appendChild(el('div', 'ts', sub));
    t.appendChild(v);
    return t;
  }

  var lastHealth = null;
  async function loadHealth() {
    if (!getPin()) return;
    var r = await api('/api/health');
    if (r.status === 200) { lastHealth = r.data; if ($('view-stats').classList.contains('active') && lastServer) renderStats(lastServer); renderQuick(); }
  }
  function healthToday() {
    if (!lastHealth || !lastHealth.days) return null;
    return lastHealth.days.filter(function (x) { return x.date === lastHealth.today; })[0] || null;
  }
  function nfmt(n) { return Number(n).toLocaleString('en-US'); }
  var STEP_GOAL = 10000;
  function healthTile() {
    var t = tile('wide');
    t.style.cursor = 'default';
    t.appendChild(el('div', 'tl', 'Apple Watch'));
    var h = healthToday();
    if (!lastHealth || !lastHealth.days.length) {
      t.appendChild(el('div', 'tt', 'Nothing yet'));
      t.lastChild.style.maxWidth = 'none';
      t.appendChild(el('div', 'ts', 'Run the Health Sync shortcut on your iPhone to send today\u2019s numbers.'));
      return t;
    }
    var steps = h && h.steps != null ? h.steps : null;
    t.appendChild(el('div', 'tt', steps != null ? nfmt(steps) + ' steps today' : 'No steps yet today'));
    t.lastChild.style.maxWidth = 'none';
    if (steps != null) t.appendChild(barRow('of ' + nfmt(STEP_GOAL) + ' goal', steps / STEP_GOAL * 100));
    var lines = [];
    if (h) {
      var hr = [];
      if (h.restingHR != null) hr.push('resting ' + Math.round(h.restingHR));
      if (h.avgHR != null) hr.push('avg ' + Math.round(h.avgHR));
      if (h.lastHR != null) hr.push('last ' + Math.round(h.lastHR));
      if (hr.length) lines.push('Heart: ' + hr.join(' \u00b7 ') + ' bpm');
      if (h.sleepHours != null) lines.push('Sleep: ' + h.sleepHours.toFixed(1) + ' h');
      var ac = [];
      if (h.activeKcal != null) ac.push(Math.round(h.activeKcal) + ' kcal active');
      if (h.exerciseMin != null) ac.push(Math.round(h.exerciseMin) + ' min exercise');
      if (ac.length) lines.push(ac.join(' \u00b7 '));
      if (h.workoutCount) lines.push('Workouts: ' + Math.round(h.workoutCount) + (h.workoutMin != null ? ' (' + Math.round(h.workoutMin) + ' min)' : ''));
    }
    var withSteps = lastHealth.days.filter(function (x) { return x.steps != null; }).slice(0, 7);
    if (withSteps.length > 1) lines.push(withSteps.length + '-day average: ' + nfmt(Math.round(withSteps.reduce(function (a, x) { return a + x.steps; }, 0) / withSteps.length)) + ' steps');
    var newest = lastHealth.days[0];
    if (newest && newest.syncedAt) lines.push('Synced ' + ago(new Date(newest.syncedAt).toISOString()));
    lines.forEach(function (x) { var n = el('div', 'ts', x); n.style.marginTop = '10px'; t.appendChild(n); });
    return t;
  }

  var lastLog = null, openLog = null;
  async function loadLog() {
    if (!getPin()) return;
    var r = await api('/api/claude-log');
    if (r.status === 200) { lastLog = r.data; if ($('view-stats').classList.contains('active') && lastServer) renderStats(lastServer); renderQuick(); }
  }
  function logWhen(at) { return ago(new Date(at).toISOString()); }
  function logTile() {
    var t = tile('wide');
    t.style.cursor = 'default';
    t.appendChild(el('div', 'tl', 'Claude log'));
    var n = lastLog ? lastLog.total : 0;
    t.appendChild(el('div', 'tt', n ? n + (n === 1 ? ' entry' : ' entries') : 'Nothing yet'));
    t.lastChild.style.maxWidth = 'none';
    if (!n) {
      t.appendChild(el('div', 'ts', 'Chats sent from your Shortcut or saved by Claude\u2019s connector show up here.'));
      return t;
    }
    lastLog.items.slice(0, 8).forEach(function (it) {
      var row = el('div', 'lgrow');
      row.appendChild(el('div', 'lgt', it.title));
      row.appendChild(el('div', 'lgm', logWhen(it.at) + ' \u00b7 ' + (it.kind === 'start' ? 'session' : it.source === 'connector' ? 'saved by Claude' : 'Shortcut')));
      if (openLog === it.id) {
        var d = el('div', 'lgd');
        if (it.question) { d.appendChild(el('b', '', 'You')); d.appendChild(document.createTextNode(it.question)); }
        if (it.answer) { d.appendChild(el('b', '', 'Claude')); d.appendChild(document.createTextNode(it.answer)); }
        if (it.summary) { d.appendChild(el('b', '', 'Summary')); d.appendChild(document.createTextNode(it.summary)); }
        var del = el('button', 'lgdel', 'Delete');
        del.type = 'button';
        del.addEventListener('click', async function (e) {
          e.stopPropagation();
          await api('/api/claude-log/' + it.id + '/delete', { method: 'POST', body: {} });
          openLog = null;
          loadLog();
        });
        d.appendChild(del);
        row.appendChild(d);
      }
      row.addEventListener('click', function () { openLog = openLog === it.id ? null : it.id; renderStats(lastServer || undefined); });
      t.appendChild(row);
    });
    return t;
  }

  function renderStats(d) {
    statTiles.textContent = '';
    srvWrap.textContent = '';

    // Claude usage, always available (no server needed)
    var u = tile('wide');
    var s = effective(state.sessionPct, state.sessionResetAt), w = effective(state.weeklyPct, state.weeklyResetAt);
    u.appendChild(el('div', 'tl', 'Claude usage'));
    u.appendChild(el('div', 'tt', Math.round(s.pct) + '% of session used'));
    u.appendChild(barRow('Session', s.pct));
    u.appendChild(barRow('Weekly', w.pct));
    if (state.updatedAt) { var up = el('div', 'ts', 'updated ' + ago(new Date(state.updatedAt).toISOString())); up.style.marginTop = '10px'; u.appendChild(up); }
    statTiles.appendChild(gradFrame(u, stateByLimits(Math.max(s.pct, w.pct), 60, 90), true)); // good under 60%, warn 60-90%, bad 90%+

    if (d) {
      var hr = tile('wide');
      hr.appendChild(el('div', 'tl', 'Lights on today'));
      var ids = Object.keys(d.onSec || {});
      var tot = ids.reduce(function (a, k) { return a + d.onSec[k]; }, 0);
      hr.appendChild(el('div', 'tt', ids.length ? dur(tot) + ' total' : 'Collecting…'));
      var hb = el('div', 'hrs');
      ids.sort(function (x, y) { return d.onSec[y] - d.onSec[x]; }).forEach(function (id) {
        var f = (d.lights || []).filter(function (x) { return x.id === id; })[0];
        var row = barRow(displayName(id, f && f.name), 0);
        row.querySelector('.num').textContent = dur(d.onSec[id]);
        row.querySelector('i').style.width = Math.min(100, d.onSec[id] / Math.max(d.elapsedSec, 60) * 100) + '%';
        hb.appendChild(row);
      });
      if (!ids.length) hr.appendChild(el('div', 'ts', 'The server checks your lights every minute. Check back soon.'));
      hr.appendChild(hb);
      statTiles.appendChild(hr);

      var r = d.railway;
      if (r) {
        var rt = tile('wide');
        rt.appendChild(el('div', 'tl', 'Railway spend'));
        rt.appendChild(el('div', 'tt', money(r.used) + (r.source === 'railway' ? ' used this period' : ' estimated so far')));
        var pct = r.used / r.included * 100;
        var rb = barRow('of $' + r.included + ' included', pct);
        rt.appendChild(rb);
        var lines = [];
        if (r.source === 'railway') {
          if (r.projected != null) lines.push('On pace for about ' + money(r.projected) + (r.projected > r.included ? ' (you pay the extra above $' + r.included + ')' : ' by the end of the period'));
          if (r.periodEnd) lines.push('Period ends ' + new Date(r.periodEnd).toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric' }) + (r.daysLeft != null ? ' · ' + r.daysLeft + ' days left' : ''));
          lines.push('Hobby plan is billed $' + r.included + ' either way; only usage above it costs extra.');
        } else {
          lines.push('Priced from this server\u2019s own CPU and memory since ' + new Date(r.since).toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric' }) + '. Leaves out your volume and network, so the real number is higher.');
          lines.push(r.hasToken ? 'Railway didn\u2019t answer: ' + (r.error || 'unknown error') : 'For the exact number, add RAILWAY_API_TOKEN in Railway Variables (Account settings \u2192 Tokens).');
        }
        if (r.source === 'railway' && r.error) lines.push('Last refresh failed: ' + r.error);
        lines.forEach(function (x) { var n = el('div', 'ts', x); n.style.marginTop = '10px'; rt.appendChild(n); });
        statTiles.appendChild(gradFrame(rt, stateByLimits(pct, 60, 90), true)); // teal under 60% of the included $5, yellow 60-90%, red 90%+
      }
    }

    statTiles.appendChild(healthTile());
    statTiles.appendChild(logTile());

    if (!d) {
      var n;
      if (d !== false && getPin()) n = loadingNote('Loading server stats…');
      else { n = tile('wide tile-note'); n.textContent = d === false ? 'Could not load server stats.' : 'Open the Lights tab once and enter your PIN to see server stats here.'; }
      statTiles.appendChild(n);
      return;
    }

    var hsText = { signed_in: ['signed in', false], needs_code: ['needs code', true], login_failed: ['login failed', true], ready: ['ready', false], not_set_up: ['not set up', true] }[d.hubspace] || [d.hubspace, false];
    var nx = d.schedules && d.schedules.next;
    var nameOf = function (id) {
      var f = (d.lights || []).filter(function (x) { return x.id === id; })[0];
      return displayName(id, f && f.name);
    };
    var upState = srvPing && srvPing.state === 'off' ? 'bad' : (d.uptimeSec < 600 || (srvPing && srvPing.state === 'lag') ? 'warn' : 'good'); // warn: restarted in the last 10 minutes or slow
    statTiles.appendChild(gradFrame(statTile('Uptime', dur(d.uptimeSec), d.memoryMB + ' MB memory'), upState, false));
    statTiles.appendChild(statTile('Hubspace', hsText[0], null, hsText[1]));
    statTiles.appendChild(statTile('Requests today', String(d.requests)));
    statTiles.appendChild(statTile('Errors today', String(d.errors), null, d.errors > 0));
    statTiles.appendChild(statTile('Schedules', d.schedules.active + ' active', nx ? 'next: ' + nameOf(nx.id) + ' ' + nx.edge + ' ' + fmt12(nx.hm) : null));
    statTiles.appendChild(statTile('Lights on', lights.filter(function (l) { return l.on && l.available; }).length + ' of ' + lights.length, null));

    if (d.lastCommand) {
      var lc = tile('wide');
      lc.appendChild(el('div', 'tl', 'Last command'));
      lc.appendChild(el('div', 'tt', nameOf(d.lastCommand.id)));
      lc.appendChild(el('div', 'ts', ago(d.lastCommand.at)));
      statTiles.appendChild(lc);
    }

    // Latency table
    var tzName = d.tz === 'America/Tijuana' || d.tz === 'America/Los_Angeles' ? 'Pacific' : d.tz;
    var c1 = el('div', 'srv');
    c1.appendChild(el('div', 'srv-h', 'Hubspace latency p95'));
    var big = el('div', 'srv-big num');
    if (d.latency.overall == null) {
      big.appendChild(el('span', 'none', '–'));
      big.appendChild(el('small', '', 'no calls yet today'));
    } else {
      var t = (d.latency.overall / 1000).toFixed(2);
      big.appendChild(el('span', '', t.slice(0, -1)));
      big.appendChild(el('span', 'dim', t.slice(-1)));
      big.appendChild(el('span', 'unit', 's'));
      big.appendChild(el('small', '', 'all calls · today'));
    }
    c1.appendChild(big);
    var tbl = document.createElement('table');
    tbl.className = 'srv-tbl';
    var thead = document.createElement('tr');
    thead.appendChild(el('th', '', 'Call'));
    ['00h', '04h', '08h', '12h', '16h', '20h'].forEach(function (h) { thead.appendChild(el('th', '', h)); });
    tbl.appendChild(thead);
    [['list-lights', 'list'], ['set-light', 'set'], ['sign-in', 'login']].forEach(function (def) {
      var row = (d.latency.rows || []).filter(function (r) { return r.name === def[0]; })[0];
      var tr = document.createElement('tr');
      var first = document.createElement('td');
      first.appendChild(el('span', 'srv-code', def[1]));
      tr.appendChild(first);
      for (var i = 0; i < 6; i++) {
        var v = row ? row.blocks[i] : null;
        tr.appendChild(el('td', v == null ? 'none' : v >= 2500 ? 'slow' : '', v == null ? '–' : sec(v)));
      }
      tbl.appendChild(tr);
    });
    c1.appendChild(tbl);
    c1.appendChild(el('div', 'ts', 'Pacific time · orange = slower than 2.5 s'));
    c1.lastChild.style.cssText = 'margin-top:14px;font-size:12px;padding-bottom:6px';
    srvWrap.appendChild(d.latency.overall == null ? c1 : gradFrame(c1, stateByLimits(d.latency.overall, 1500, 2500), false)); // good under 1.5 s, warn 1.5-2.5 s, bad 2.5 s+
  }

  // ---------- Stats > Trends (daily history charts) ----------
  var statsMode = 'overview', trendDays = 30, trendData = null, trendSeq = 0;
  var trendsWrap = $('trendsWrap');
  var SVGNS = 'http://www.w3.org/2000/svg';
  function svgEl(tag, attrs) {
    var n = document.createElementNS(SVGNS, tag);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  }
  function setStatsMode(m) {
    statsMode = m;
    Array.prototype.forEach.call(document.querySelectorAll('#stSeg button'), function (b) { b.classList.toggle('on', b.getAttribute('data-st') === m); });
    var tr = m === 'trends';
    statTiles.classList.toggle('st-hide', tr);
    srvWrap.classList.toggle('st-hide', tr);
    $('setTiles').classList.toggle('st-hide', tr);
    trendsWrap.classList.toggle('st-hide', !tr);
    if (tr) loadTrends();
  }
  Array.prototype.forEach.call(document.querySelectorAll('#stSeg button'), function (b) {
    b.addEventListener('click', function () { setStatsMode(b.getAttribute('data-st')); });
  });

  function dayKeys(n, tz) {
    var today = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date()).split('-');
    var base = Date.UTC(+today[0], +today[1] - 1, +today[2]), out = [];
    for (var i = n - 1; i >= 0; i--) out.push(new Date(base - i * 86400000).toISOString().slice(0, 10));
    return out;
  }
  function shortDay(key) { return new Date(key + 'T12:00:00Z').toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }); }
  function niceMax(v) {
    if (!(v > 0)) return 1;
    var p = Math.pow(10, Math.floor(Math.log(v) / Math.LN10)), f = v / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
  }
  function vals(series) { return series.filter(function (x) { return x.v != null; }).map(function (x) { return x.v; }); }
  function avgOf(series) { var v = vals(series); return v.length ? v.reduce(function (a, b) { return a + b; }, 0) / v.length : null; }
  function sumOf(series) { return vals(series).reduce(function (a, b) { return a + b; }, 0); }
  function hm(hours) { var m = Math.round(hours * 60); return Math.floor(m / 60) + 'h ' + (m % 60) + 'm'; }
  function num0(v) { return Math.round(v).toLocaleString('en-US'); }

  /* One series as bars or a line. Tap or drag on the chart to read any day. o: { type, color, fmt, goal, goalLabel, tickFmt } */
  function trendChart(series, o) {
    var W = 300, H = 112, L = 30, T = 8, B = 4, pw = W - L - 2, ph = H - T - B, n = series.length;
    var wrap = el('div');
    var read = el('div', 'tr-read');
    var rl = el('span'), rr = el('span');
    read.appendChild(rl); read.appendChild(rr);
    wrap.appendChild(read);
    var svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, 'class': 'tr-chart', role: 'img', 'aria-label': o.label || 'chart' });
    var v = vals(series), mx = v.length ? Math.max.apply(null, v) : 0, mn = v.length ? Math.min.apply(null, v) : 0;
    var top, bot;
    if (o.type === 'line') {
      var pad = Math.max(2, (mx - mn) * 0.25);
      bot = Math.floor(mn - pad); top = Math.ceil(mx + pad);
    } else { bot = 0; top = niceMax(Math.max(mx, o.goal || 0)); }
    var yOf = function (x) { return T + ph - (x - bot) / (top - bot) * ph; };
    var xOf = function (i) { return L + (i + 0.5) * pw / n; };
    var tf = o.tickFmt || function (x) { return String(Math.round(x * 10) / 10); };
    [[top, T], [bot, T + ph]].forEach(function (g) {
      svg.appendChild(svgEl('line', { x1: L, x2: W - 2, y1: g[1] + 0.5, y2: g[1] + 0.5, 'class': 'tr-grid' }));
      var t = svgEl('text', { x: L - 5, y: g[1] + 3, 'text-anchor': 'end' });
      t.textContent = tf(g[0]);
      svg.appendChild(t);
    });
    if (o.goal != null && o.goal > bot && o.goal < top) {
      svg.appendChild(svgEl('line', { x1: L, x2: W - 2, y1: yOf(o.goal) + 0.5, y2: yOf(o.goal) + 0.5, 'class': 'tr-goal' }));
      var gt = svgEl('text', { x: W - 3, y: yOf(o.goal) - 3, 'text-anchor': 'end' });
      gt.textContent = o.goalLabel || 'goal';
      svg.appendChild(gt);
    }
    var marks = [];
    if (o.type === 'line') {
      var pts = [];
      series.forEach(function (x, i) { if (x.v != null) pts.push(xOf(i).toFixed(1) + ',' + yOf(x.v).toFixed(1)); });
      if (pts.length > 1) svg.appendChild(svgEl('polyline', { points: pts.join(' '), fill: 'none', stroke: o.color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    } else {
      var bw = Math.min(24, Math.max(1.5, pw / n * 0.7));
      series.forEach(function (x, i) {
        if (x.v == null || x.v <= 0) { marks.push(null); return; }
        var h = Math.max(1, (x.v - bot) / (top - bot) * ph), y = T + ph - h, bx = xOf(i) - bw / 2, r = Math.min(4, bw / 2, h);
        var d = 'M' + bx + ',' + (y + h) + 'V' + (y + r) + 'Q' + bx + ',' + y + ' ' + (bx + r) + ',' + y + 'H' + (bx + bw - r) + 'Q' + (bx + bw) + ',' + y + ' ' + (bx + bw) + ',' + (y + r) + 'V' + (y + h) + 'Z';
        var p = svgEl('path', { d: d, fill: o.color });
        svg.appendChild(p);
        marks.push(p);
      });
    }
    var dot = null;
    if (o.type === 'line') { dot = svgEl('circle', { r: 4, fill: o.color, stroke: '#1b1b1d', 'stroke-width': 2, visibility: 'hidden' }); svg.appendChild(dot); }
    var sel = -1;
    function select(i) {
      if (i < 0 || i >= n) return;
      sel = i;
      var x = series[i];
      rl.textContent = shortDay(x.key);
      rr.textContent = '';
      var b = el('b', '', x.v == null ? 'no data' : o.fmt(x.v));
      rr.appendChild(b);
      marks.forEach(function (m, j) { if (m) m.setAttribute('opacity', j === i ? '1' : '0.7'); });
      if (dot) {
        if (x.v == null) dot.setAttribute('visibility', 'hidden');
        else { dot.setAttribute('cx', xOf(i)); dot.setAttribute('cy', yOf(x.v)); dot.setAttribute('visibility', 'visible'); }
      }
    }
    function fromEvent(e) {
      var r = svg.getBoundingClientRect(), px = (e.clientX - r.left) / r.width * W;
      return Math.max(0, Math.min(n - 1, Math.floor((px - L) / pw * n)));
    }
    var down = false;
    svg.addEventListener('pointerdown', function (e) { down = true; select(fromEvent(e)); });
    svg.addEventListener('pointermove', function (e) { if (down || e.pointerType === 'mouse') select(fromEvent(e)); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(function (ev) { svg.addEventListener(ev, function () { down = false; }); });
    var last = -1;
    series.forEach(function (x, i) { if (x.v != null) last = i; });
    select(last >= 0 ? last : n - 1);
    wrap.appendChild(svg);
    var xs = el('div', 'tr-x');
    xs.appendChild(el('span', '', shortDay(series[0].key)));
    xs.appendChild(el('span', '', 'today'));
    wrap.appendChild(xs);
    return wrap;
  }

  function trendCard(title, big, sub, chart) {
    var t = tile('wide tr-card');
    t.appendChild(el('div', 'tl', title));
    t.appendChild(el('div', 'tt', big));
    if (sub) t.appendChild(el('div', 'ts', sub));
    if (chart) t.appendChild(chart);
    return t;
  }
  function noDataCard(title, why) { return trendCard(title, 'No data yet', why, null); }

  function renderTrends() {
    trendsWrap.textContent = '';
    var rng = el('div', 'tr-range');
    [7, 30, 90].forEach(function (n) {
      var b = el('button', n === trendDays ? 'on' : '', n + 'D');
      b.type = 'button';
      b.addEventListener('click', function () { if (trendDays !== n) { trendDays = n; trendData = null; loadTrends(); } });
      rng.appendChild(b);
    });
    trendsWrap.appendChild(rng);
    var d = trendData;
    if (d === undefined || d === null) { trendsWrap.appendChild(d === null ? loadingNote('Loading trends…') : tile('wide tile-note', null)); return; }
    if (d === false) { var bad = tile('wide tile-note'); bad.textContent = 'Could not load trends.'; trendsWrap.appendChild(bad); return; }
    var keys = dayKeys(trendDays, d.tz || 'America/Tijuana');
    var hist = {}, hlth = {};
    d.days.forEach(function (x) { hist[x.date] = x; });
    d.health.forEach(function (x) { hlth[x.date] = x; });
    var build = function (map, f) { return keys.map(function (k) { var r = map[k]; return { key: k, v: r ? f(r) : null }; }); };
    var num = function (x) { return typeof x === 'number' ? x : null; };

    // Lights on
    var lights = build(hist, function (r) { return num(r.lightsOnSec) == null ? null : r.lightsOnSec / 3600; });
    if (vals(lights).length) {
      var lavg = avgOf(lights), lbest = lights.slice().sort(function (a, b) { return (b.v || 0) - (a.v || 0); })[0];
      trendsWrap.appendChild(trendCard('Lights on per day', hm(lavg) + ' a day', 'busiest: ' + shortDay(lbest.key) + ' · ' + hm(lbest.v),
        trendChart(lights, { type: 'bar', color: '#f5c26b', fmt: hm, label: 'Lights on per day', tickFmt: function (x) { return Math.round(x) + 'h'; } })));
    } else trendsWrap.appendChild(noDataCard('Lights on per day', 'The server logs it daily. It fills in from today.'));

    // Steps, sleep, heart rate (Apple Watch)
    var steps = build(hlth, function (r) { return num(r.steps); });
    var sleep = build(hlth, function (r) { return num(r.sleepHours); });
    var rhr = build(hlth, function (r) { return num(r.restingHR); });
    if (vals(steps).length) trendsWrap.appendChild(trendCard('Steps', num0(avgOf(steps)) + ' a day', 'goal 10,000 · hit it ' + vals(steps).filter(function (x) { return x >= 10000; }).length + ' of ' + vals(steps).length + ' days',
      trendChart(steps, { type: 'bar', color: '#7bd88f', fmt: num0, goal: 10000, goalLabel: '10K', label: 'Steps per day', tickFmt: function (x) { return x >= 1000 ? Math.round(x / 1000) + 'K' : String(Math.round(x)); } })));
    else trendsWrap.appendChild(noDataCard('Steps', 'Send health numbers from the Apple Watch Shortcut to see them here.'));
    if (vals(sleep).length) trendsWrap.appendChild(trendCard('Sleep', hm(avgOf(sleep)) + ' a night', 'shortest: ' + hm(Math.min.apply(null, vals(sleep))),
      trendChart(sleep, { type: 'bar', color: '#9aa7ff', fmt: hm, label: 'Sleep per night', tickFmt: function (x) { return Math.round(x) + 'h'; } })));
    if (vals(rhr).length) trendsWrap.appendChild(trendCard('Resting heart rate', Math.round(avgOf(rhr)) + ' bpm average', 'lowest ' + Math.min.apply(null, vals(rhr)) + ' · highest ' + Math.max.apply(null, vals(rhr)),
      trendChart(rhr, { type: 'line', color: '#ff7a8a', fmt: function (x) { return Math.round(x) + ' bpm'; }, label: 'Resting heart rate', tickFmt: function (x) { return String(Math.round(x)); } })));

    // Railway spend per day: difference between two days of the same billing period
    var spend = keys.map(function (k, i) {
      var a = hist[k], b = i ? hist[keys[i - 1]] : null;
      if (!a || !b || num(a.railwayUsed) == null || num(b.railwayUsed) == null || a.railwayPeriodStart !== b.railwayPeriodStart) return { key: k, v: null };
      return { key: k, v: Math.max(0, a.railwayUsed - b.railwayUsed) };
    });
    if (vals(spend).length) {
      var sm = function (x) { return '$' + x.toFixed(3); };
      trendsWrap.appendChild(trendCard('Railway spend per day', '$' + sumOf(spend).toFixed(2) + ' in ' + vals(spend).length + ' days', 'average ' + sm(avgOf(spend)) + ' a day',
        trendChart(spend, { type: 'bar', color: '#4fd1c5', fmt: sm, label: 'Railway spend per day', tickFmt: function (x) { return '$' + (Math.round(x * 100) / 100); } })));
    } else trendsWrap.appendChild(noDataCard('Railway spend per day', 'Needs two days of real Railway numbers. It fills in tomorrow.'));

    // Server traffic
    var reqs = build(hist, function (r) { return num(r.requests); });
    if (vals(reqs).length) {
      var errs = sumOf(build(hist, function (r) { return num(r.errors); }));
      var lat = avgOf(build(hist, function (r) { return num(r.latencyP95); }));
      trendsWrap.appendChild(trendCard('Server requests per day', num0(avgOf(reqs)) + ' a day', errs + (errs === 1 ? ' error' : ' errors') + ' in this range' + (lat != null ? ' · typical slow call ' + (lat / 1000).toFixed(2) + ' s' : ''),
        trendChart(reqs, { type: 'bar', color: '#8ab4f8', fmt: num0, label: 'Requests per day', tickFmt: function (x) { return x >= 1000 ? (Math.round(x / 100) / 10) + 'K' : String(Math.round(x)); } })));
    }

    // Tasks
    var done = build(hist, function (r) { return num(r.tasksDone); });
    var lastRec = d.days.length ? d.days[d.days.length - 1] : null;
    if (vals(done).length && sumOf(done) > 0) trendsWrap.appendChild(trendCard('Tasks done per day', sumOf(done) + ' done', lastRec && lastRec.tasksOpen != null ? lastRec.tasksOpen + ' open now' : null,
      trendChart(done, { type: 'bar', color: '#c792ea', fmt: num0, label: 'Tasks done per day', tickFmt: function (x) { return String(Math.round(x)); } })));

    // BajaMotors snapshot
    if (lastRec && (lastRec.carsActive || lastRec.carsSold)) {
      var fig = el('div', 'tr-fig');
      [['In progress', String(lastRec.carsActive || 0) + ' cars'], ['Sold', String(lastRec.carsSold || 0)], ['Money in cars', '$' + num0(lastRec.carsTiedUsd || 0)], ['Realized profit', '$' + num0(lastRec.carsRealizedUsd || 0)]].forEach(function (f) {
        var c = el('div'); c.appendChild(el('div', 'ts', f[0])); c.appendChild(el('div', 'tv', f[1])); fig.appendChild(c);
      });
      var bt = trendCard('BajaMotors now', 'Car pipeline', null, fig);
      trendsWrap.appendChild(bt);
    }

    var foot = tile('wide tile-note');
    foot.textContent = d.first ? 'Tracking since ' + shortDay(d.first) + '. The server saves one record a day, so charts get richer over time.' : 'Tracking starts now.';
    trendsWrap.appendChild(foot);
  }

  async function loadTrends() {
    if (!getPin()) { trendData = false; renderTrends(); return; }
    var seq = ++trendSeq;
    if (!trendData) { trendData = null; }
    renderTrends();
    var r = await api('/api/history?days=' + trendDays);
    if (seq !== trendSeq) return;
    if (r.status === 401) { setPin(''); trendData = false; renderTrends(); return; }
    trendData = r.status === 200 ? r.data : false;
    renderTrends();
  }

  async function loadServer() {
    if (!getPin()) { renderStats(null); return; }
    var r = await api('/api/server');
    if (r.status === 200) { lastServer = r.data; railAt = Date.now(); renderStats(r.data); renderQuick(); paintRail(); loadLog(); loadHealth(); return; }
    if (r.status === 401) { setPin(''); renderStats(null); return; }
    renderStats(false);
  }



  /* ---------- phone notifications (Web Push) ---------- */
  var PUSH_KEY = 'claude-usage-push'; // '1' when this phone is subscribed
  function pushSupported() { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; }
  function pushOn() { try { return localStorage.getItem(PUSH_KEY) === '1'; } catch (e) { return false; } }
  function pushPrefs() { return { heatC: heatC, units: wxUnits }; }
  function syncPushPrefs() { if (pushOn()) api('/api/push/prefs', { method: 'POST', body: pushPrefs() }); }
  function keyBytes(b64) { var s = b64.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; var t = atob(s), a = new Uint8Array(t.length); for (var i = 0; i < t.length; i++) a[i] = t.charCodeAt(i); return a; }
  async function turnOnPush() {
    if (!pushSupported()) { toast('Add the app to your Home Screen first, then open it from there'); return; }
    var perm = await Notification.requestPermission();
    if (perm !== 'granted') { toast('Notifications are blocked. Allow them in iPhone Settings > Notifications'); return; }
    var k = await api('/api/push');
    if (k.status !== 200) { toast('Could not reach the server'); return; }
    try {
      var reg = await navigator.serviceWorker.ready;
      var sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(k.data.publicKey) });
      var r = await api('/api/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON(), prefs: pushPrefs() } });
      if (r.status !== 200) { toast(r.data.error || 'Could not turn on notifications'); return; }
      try { localStorage.setItem(PUSH_KEY, '1'); } catch (e) {}
      toast('Notifications on');
    } catch (e) { toast('Could not turn on notifications'); }
    loadSettings();
  }
  async function turnOffPush() {
    try {
      var reg = await navigator.serviceWorker.ready;
      var sub = await reg.pushManager.getSubscription();
      if (sub) { await api('/api/push/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } }); await sub.unsubscribe(); }
    } catch (e) {}
    try { localStorage.removeItem(PUSH_KEY); } catch (e) {}
    toast('Notifications off');
    loadSettings();
  }
  async function testPush() {
    var r = await api('/api/push/test', { method: 'POST', body: {} });
    toast(r.status === 200 ? 'Test sent' : (r.data.error || 'Could not send the test'));
  }

  /* ---------- settings sheet ---------- */
  var settingsSheet = $('settingsSheet');
  var pendingRestore = null;
  function openSettings() {
    document.documentElement.classList.add('set-open'); // keeps the bottom bar visible under the sheet
    var st = document.querySelector('.tab[data-action="settings"]');
    if (st) { st.classList.add('tmp-on'); placeInd(true); } // highlight the Settings icon while it is open
    scrim.classList.add('open');
    settingsSheet.classList.add('open');
    pendingRestore = null;
    loadSettings();
  }
  function closeSettings() {
    document.documentElement.classList.remove('set-open');
    var st = document.querySelector('.tab[data-action="settings"]');
    if (st) { st.classList.remove('tmp-on'); placeInd(true); }
    scrim.classList.remove('open');
    settingsSheet.classList.remove('open');
  }
  $('setDone').addEventListener('click', closeSettings);
  function setSec(box, title) { var s = el('div', 'setsec'); s.appendChild(el('h3', '', title)); box.appendChild(s); return s; }
  function setRow(sec, label, value, bad) {
    var r = el('div', 'setrow');
    r.appendChild(el('span', '', label));
    r.appendChild(el('span', bad ? 'bad' : '', value));
    sec.appendChild(r);
  }
  function setBtn(parent, label, fn) {
    var b = el('button', 'setbtn', label);
    b.type = 'button';
    b.addEventListener('click', fn);
    parent.appendChild(b);
    return b;
  }
  function whenStr(ms, tz) {
    return new Date(ms).toLocaleString('en-US', { timeZone: tz || 'America/Los_Angeles', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' Pacific';
  }
  async function loadSettings() {
    var box = $('setBody');
    if (!getPin()) { box.textContent = ''; box.appendChild(el('p', 'hint', 'Enter your PIN on the Lights tab first.')); return; }
    var r = await api('/api/settings');
    var pp = await api('/api/push');
    var alertPrefs = (pp.status === 200 && pp.data && pp.data.prefs && pp.data.prefs.alerts) || {};
    box.textContent = '';
    if (r.status !== 200) { box.appendChild(el('p', 'hint', r.data.error || 'Could not load settings.')); return; }
    var d = r.data;

    var c = setSec(box, 'Connections');
    var hsT = { signed_in: ['signed in', false], needs_code: ['needs code', true], login_failed: ['login failed', true], ready: ['ready', false], not_set_up: ['not set up', true] }[d.hubspace] || [d.hubspace, false];
    setRow(c, 'Hubspace', hsT[0], hsT[1]);
    setRow(c, 'Railway token', d.railwayToken ? 'added' : 'not added', !d.railwayToken);

    var b = setSec(box, 'Backups');
    setRow(b, 'Last backup', d.backups.last ? whenStr(d.backups.last.at, d.tz) : 'none yet', !d.backups.last);
    setRow(b, 'Daily copies kept', d.backups.count + ' of ' + d.backups.keep);
    if (d.backups.error) setRow(b, 'Last error', d.backups.error, true);
    var bb = el('div', 'setbtns');
    setBtn(bb, 'Back up now', async function () {
      var x = await api('/api/backup/now', { method: 'POST', body: {} });
      toast(x.status === 200 ? 'Backed up' : (x.data.error || 'Backup failed'));
      loadSettings();
    });
    setBtn(bb, 'Share backup', shareBackup);
    setBtn(bb, 'Restore from file', function () { $('setFile').value = ''; $('setFile').click(); });
    b.appendChild(bb);
    var note = el('div', 'setnote', 'Hubspace login tokens are never included. A restore keeps an undo copy first.');
    b.appendChild(note);
    if (pendingRestore) {
      var pr = el('div', 'setnote', 'Restore ' + pendingRestore.names.join(', ') + (pendingRestore.at ? ' from ' + whenStr(pendingRestore.at, d.tz) : '') + '? This replaces what is on the server now.');
      b.appendChild(pr);
      var rb = el('div', 'setbtns');
      setBtn(rb, 'Yes, restore', async function () {
        var x = await api('/api/backup/restore', { method: 'POST', body: pendingRestore.data });
        pendingRestore = null;
        toast(x.status === 200 ? 'Restored' : (x.data.error || 'Restore failed'));
        loadSettings(); loadLog(); loadHealth(); pullUsage();
      });
      setBtn(rb, 'Cancel', function () { pendingRestore = null; loadSettings(); });
      b.appendChild(rb);
    }

    var s = setSec(box, 'Security');
    setRow(s, 'Wrong PIN tries since restart', String(d.security.wrongPinsSinceStart), d.security.wrongPinsSinceStart > 0);
    setRow(s, 'Locked out right now', String(d.security.lockedNow), d.security.lockedNow > 0);
    s.appendChild(el('div', 'setnote', 'To change your PIN, edit APP_PIN in Railway Variables. Use 6 or more characters.'));
    var fOn = faceOn();
    setRow(s, 'Face ID', fOn ? 'on for this phone' : (d.faceId ? 'set up on another device' : 'off'));
    s.appendChild(el('div', 'setnote', 'With Face ID on, this phone forgets your PIN. It asks for Face ID when you open the app and after 5 minutes away.'));
    var fb = el('div', 'setbtns');
    if (fOn) setBtn(fb, 'Turn off Face ID', turnOffFace); else setBtn(fb, 'Set up Face ID', setupFace);
    s.appendChild(fb);
    var sb = el('div', 'setbtns');
    setBtn(sb, 'Sign out of this phone', function () { if (faceOn()) { closeSettings(); showLock(); return; } setPin(''); closeSettings(); lastServer = null; lastLog = null; lastHealth = null; renderStats(null); renderQuick(); toast('Signed out'); });
    s.appendChild(sb);

    var nsec = setSec(box, 'Notifications');
    setRow(nsec, 'Alerts on this phone', !pushSupported() ? 'needs Home Screen app' : pushOn() ? 'on' : 'off');
    nsec.appendChild(el('div', 'setnote', 'Choose which alerts this phone gets.'));
    [['heat', 'Heat', 'Above your heat limit'], ['railway', 'Railway spend', 'At 80% and 95%'], ['claude', 'Claude usage', 'At 80%'], ['lights', 'Lights left on at night', 'Still on after 12:30 AM'], ['hubspace', 'Hubspace trouble', 'Login or connection problems'], ['errors', 'Server errors', '5 or more in 10 minutes'], ['cars', 'Car stuck too long', 'Bought 7d+, repairing 14d+, for sale 30d+']].forEach(function (x) {
      var row = el('div', 'wrow');
      var nm = el('span', 'wn', x[1]);
      nm.appendChild(el('div', 'wsub', x[2]));
      row.appendChild(nm);
      var sw = el('button', 'wsw'); sw.type = 'button'; sw.setAttribute('role', 'switch'); sw.setAttribute('aria-label', x[1]);
      sw.setAttribute('aria-checked', alertPrefs[x[0]] === false ? 'false' : 'true');
      sw.addEventListener('click', function () {
        var on = sw.getAttribute('aria-checked') !== 'true';
        sw.setAttribute('aria-checked', on ? 'true' : 'false');
        var o = {}; o[x[0]] = on;
        api('/api/push/prefs', { method: 'POST', body: { alerts: o } }).then(function (res) { if (res.status !== 200) { sw.setAttribute('aria-checked', on ? 'false' : 'true'); toast('Could not save that'); } });
      });
      row.appendChild(sw);
      nsec.appendChild(row);
    });
    var nb = el('div', 'setbtns');
    if (pushOn()) { setBtn(nb, 'Send a test', testPush); setBtn(nb, 'Turn off notifications', turnOffPush); }
    else setBtn(nb, 'Turn on notifications', turnOnPush);
    nsec.appendChild(nb);

    var a = setSec(box, 'App');
    setRow(a, 'Version', d.version);
    setRow(a, 'Server', 'Node ' + d.node.replace(/^v/, ''));
    setRow(a, 'Time zone', d.tz === 'America/Tijuana' ? 'Pacific' : d.tz);
    var wr = el('div', 'wrow');
    wr.appendChild(el('span', 'wn', 'Welcome screen'));
    var wsw = el('button', 'wsw'); wsw.type = 'button'; wsw.setAttribute('role', 'switch'); wsw.setAttribute('aria-label', 'Welcome screen');
    wsw.setAttribute('aria-checked', welcomeOn() ? 'true' : 'false');
    wsw.addEventListener('click', function () {
      var on = !welcomeOn();
      try { localStorage.setItem(WELCOME_KEY, on ? '1' : '0'); } catch (e) {}
      wsw.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    wr.appendChild(wsw);
    a.appendChild(wr);
    var br = el('div', 'wrow');
    br.appendChild(el('span', 'wn', 'Boot screen'));
    var bsw = el('button', 'wsw'); bsw.type = 'button'; bsw.setAttribute('role', 'switch'); bsw.setAttribute('aria-label', 'Boot screen');
    bsw.setAttribute('aria-checked', bootOn() ? 'true' : 'false');
    bsw.addEventListener('click', function () {
      var on = !bootOn();
      try { localStorage.setItem(BOOT_KEY, on ? '1' : '0'); } catch (e) {}
      bsw.setAttribute('aria-checked', on ? 'true' : 'false');
    });
    br.appendChild(bsw);
    a.appendChild(br);
    var ab = el('div', 'setbtns');
    setBtn(ab, 'Show all widgets', function () { hiddenW = {}; saveHidden(); chipOrder = []; try { localStorage.removeItem(CHIP_KEY); } catch (e) {} renderQuick(); toast('Widgets reset'); });
    a.appendChild(ab);
  }
  async function shareBackup() {
    var r = await fetch('/api/backup/download', { headers: { 'x-pin': getPin() } });
    if (!r.ok) { toast('Could not make the backup'); return; }
    var blob = await r.blob();
    var name = 'dashboard-backup-' + new Date().toISOString().slice(0, 10) + '.json';
    var file = new File([blob], name, { type: 'application/json' });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); return; }
    } catch (e) { return; } // sharing cancelled
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
  }
  $('setFile').addEventListener('change', function () {
    var f = $('setFile').files[0];
    if (!f) return;
    var rd = new FileReader();
    rd.onload = function () {
      var data = null;
      try { data = JSON.parse(String(rd.result)); } catch (e) {}
      if (!data || data.app !== 'dashboard-backup' || !data.files) { toast('That is not a dashboard backup'); return; }
      var names = Object.keys(data.files).filter(function (n) { return ['schedules.json', 'claude-log.json', 'claude-usage.json', 'health.json', 'cars.json'].indexOf(n) >= 0; });
      if (!names.length) { toast('Nothing to restore in that file'); return; }
      pendingRestore = { data: data, names: names.map(function (n) { return n.replace('.json', ''); }), at: data.createdAt };
      loadSettings();
    };
    rd.readAsText(f);
  });
  (function () {
    var t = tile('wide', openSettings);
    t.appendChild(el('div', 'tl', 'App'));
    t.appendChild(el('div', 'tt', 'Settings'));
    t.lastChild.style.maxWidth = 'none';
    t.appendChild(el('div', 'ts', 'Backups, connections, security'));
    $('setTiles').appendChild(t);
  })();


  /* ---------- weather page ---------- */
  var lastWeather = null, lastWxAt = 0, openStation = null;
  var UNITS_KEY = 'claude-usage-units', HEAT_KEY = 'claude-usage-heat';
  var wxUnits = 'c';
  try { wxUnits = localStorage.getItem(UNITS_KEY) === 'f' ? 'f' : 'c'; } catch (e) {}
  var heatC = 40; // alert when feels-like reaches this (stored in Celsius)
  try { var hv = parseFloat(localStorage.getItem(HEAT_KEY)); if (isFinite(hv)) heatC = hv; } catch (e) {}

  function tdeg(c) { return c == null ? '–' : Math.round(wxUnits === 'f' ? c * 9 / 5 + 32 : c) + '°'; }
  function tunit() { return wxUnits === 'f' ? '°F' : '°C'; }
  function wspd(kmh) { return kmh == null ? '–' : wxUnits === 'f' ? Math.round(kmh * 0.621371) + ' mph' : Math.round(kmh) + ' km/h'; }
  function compass(d) { return d == null ? '' : ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(d / 45) % 8]; }
  function h12(t) { var h = parseInt(String(t).slice(11, 13), 10); return (h % 12 || 12) + (h < 12 ? ' AM' : ' PM'); }

  // WMO weather code -> [label, icon kind]
  function wxKind(code) {
    if (code === 0) return ['Clear', 'sun'];
    if (code === 1) return ['Mostly clear', 'sun'];
    if (code === 2) return ['Partly cloudy', 'partly'];
    if (code === 3) return ['Overcast', 'cloud'];
    if (code === 45 || code === 48) return ['Fog', 'fog'];
    if (code >= 51 && code <= 57) return ['Drizzle', 'rain'];
    if (code >= 61 && code <= 67) return ['Rain', 'rain'];
    if (code >= 71 && code <= 77) return ['Snow', 'snow'];
    if (code >= 80 && code <= 82) return ['Showers', 'rain'];
    if (code === 85 || code === 86) return ['Snow showers', 'snow'];
    if (code >= 95) return ['Thunderstorm', 'storm'];
    return ['–', 'cloud'];
  }
  var ICONS = {
    sun: '<circle cx="12" cy="12" r="4.2" fill="#ffc94d"/><g stroke="#ffc94d" stroke-width="1.8" stroke-linecap="round"><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8"/></g>',
    moon: '<path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z" fill="#d9dcff"/>',
    cloud: '<path d="M7 18a4 4 0 0 1-.6-7.96A5.5 5.5 0 0 1 17 9.5a4.2 4.2 0 0 1 .5 8.5z" fill="#b9bcc4"/>',
    partly: '<circle cx="9" cy="8.5" r="3.4" fill="#ffc94d"/><path d="M8 19a3.6 3.6 0 0 1-.5-7.2A5 5 0 0 1 17 11a3.8 3.8 0 0 1 .4 8z" fill="#c9ccd3"/>',
    rain: '<path d="M7 14a4 4 0 0 1-.6-7.96A5.5 5.5 0 0 1 17 5.5a4.2 4.2 0 0 1 .5 8.5z" fill="#b9bcc4"/><g stroke="#6fb0ff" stroke-width="1.9" stroke-linecap="round"><path d="M8 17l-1 3M12.5 17l-1 3M17 17l-1 3"/></g>',
    storm: '<path d="M7 14a4 4 0 0 1-.6-7.96A5.5 5.5 0 0 1 17 5.5a4.2 4.2 0 0 1 .5 8.5z" fill="#9a9ea8"/><path d="M12.8 13l-3 5h2.8l-1 4 4.2-6h-2.8z" fill="#ffc94d"/>',
    fog: '<g stroke="#b9bcc4" stroke-width="2" stroke-linecap="round"><path d="M4 9h16M6 13h14M4 17h12"/></g>',
    snow: '<path d="M7 14a4 4 0 0 1-.6-7.96A5.5 5.5 0 0 1 17 5.5a4.2 4.2 0 0 1 .5 8.5z" fill="#b9bcc4"/><g fill="#fff"><circle cx="8" cy="18" r="1.3"/><circle cx="12.5" cy="19.5" r="1.3"/><circle cx="17" cy="18" r="1.3"/></g>',
  };
  function wxIcon(code, isDay, cls) {
    var k = wxKind(code)[1];
    if (k === 'sun' && isDay === false) k = 'moon';
    var s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('viewBox', '0 0 24 24');
    if (cls) s.setAttribute('class', cls);
    s.innerHTML = ICONS[k]; // fixed strings above, no data inside
    return s;
  }
  function uvLabel(u) { return u == null ? '' : u < 3 ? 'Low' : u < 6 ? 'Moderate' : u < 8 ? 'High' : u < 11 ? 'Very high' : 'Extreme'; }
  function aqiLabel(a) { return a == null ? '' : a <= 50 ? 'Good' : a <= 100 ? 'Moderate' : a <= 150 ? 'Unhealthy for sensitive groups' : a <= 200 ? 'Unhealthy' : a <= 300 ? 'Very unhealthy' : 'Hazardous'; }

  async function loadWeather(force) {
    if (!getPin()) return;
    var r = await api('/api/weather' + (force ? '?refresh=1' : ''));
    if (r.status === 200) {
      lastWeather = r.data; lastWxAt = Date.now();
      if ($('view-weather').classList.contains('active')) renderWeather();
      renderQuick();
      renderMain(); renderWx();
    } else if (r.status === 401) { setPin(''); }
    else if ($('view-weather').classList.contains('active') && !lastWeather) {
      $('wxBody').textContent = '';
      var n = tile('wide tile-note'); n.textContent = r.data.error || 'Could not load the weather.';
      $('wxBody').appendChild(n);
    }
  }
  function heatNow() {
    var d = lastWeather;
    if (!d || !d.current) return null;
    var peak = d.current.feels;
    var at = null;
    (d.hourly || []).slice(0, 12).forEach(function (h) { if (h.feels != null && (peak == null || h.feels > peak)) { peak = h.feels; at = h.t; } });
    return { peak: peak, at: at, hot: peak != null && peak >= heatC };
  }


  // ---------- Climate severity: 0 good (blue) .. 1 yellow .. 2 orange .. 3 red (dangerous) ----------
  function ramp(v, pts) { // pts: [[value, score], ...] ascending by value
    if (v == null || isNaN(v)) return 0;
    if (v <= pts[0][0]) return pts[0][1];
    for (var i = 1; i < pts.length; i++) {
      if (v <= pts[i][0]) { var a = pts[i - 1], b = pts[i]; return a[1] + (b[1] - a[1]) * (v - a[0]) / (b[0] - a[0]); }
    }
    return pts[pts.length - 1][1];
  }
  function sevUV(u) { return ramp(u, [[5, 0], [8, 1], [11, 2], [13, 2.5]]); }
  function sevAQI(a) { return ramp(a, [[50, 0], [100, 1], [150, 2], [200, 3]]); }
  function sevWind(g) { return ramp(g, [[30, 0], [50, 1], [70, 2], [95, 3]]); }
  function sevHeat(f) { // feels-like in °C, tied to the heat alert setting
    var hot = ramp(f, [[heatC - 12, 0], [heatC - 6, 1], [heatC - 2, 2], [heatC + 3, 3]]);
    var cold = ramp(-f, [[-8, 0], [-3, 1], [2, 2], [8, 3]]);
    return Math.max(hot, cold);
  }
  function sevCode(c) {
    if (c === 96 || c === 99) return 3;           // thunderstorm with hail
    if (c >= 95) return 2.2;                      // thunderstorm
    if (c === 65 || c === 67 || c === 82 || c === 75 || c === 86) return 1.6; // heavy rain/snow
    if (c === 63 || c === 81 || c === 73 || c === 66) return 1;
    if (c === 45 || c === 48) return 0.6;         // fog
    return 0;
  }
  function wxSeverity() {
    var d = lastWeather;
    if (!d || !d.current) return null;
    var c = d.current, heat = heatNow();
    var parts = {
      heat: sevHeat(heat && heat.peak != null ? Math.max(heat.peak, c.feels == null ? -99 : c.feels) : c.feels),
      air: d.air ? sevAQI(d.air.aqi) : 0,
      uv: sevUV(c.uv),
      wind: sevWind(c.gustKmh),
      sky: sevCode(c.code),
    };
    var top = 'heat';
    Object.keys(parts).forEach(function (k) { if (parts[k] > parts[top]) top = k; });
    return { level: parts[top], why: top, parts: parts };
  }

  function openWeather() {
    goTab('home');
    document.querySelectorAll('.view').forEach(function (v) { v.classList.toggle('active', v.id === 'view-weather'); });
    window.scrollTo(0, 0);
    renderWeather();
    loadWeather(false);
  }
  $('wxBack').addEventListener('click', function () { goTab('home'); });

  function avCard(box, a) {
    var t = tile('wide wx-av', function () { openStation = openStation === a.id ? null : a.id; renderWeather(); });
    t.appendChild(el('div', 'tl', a.name || 'Airport'));
    var tt = el('div', 'tt', a.id);
    if (!a.missing) tt.appendChild(el('span', 'wx-cat ' + a.cat, a.cat));
    if (a.old) tt.appendChild(el('span', 'wx-old', 'OLD'));
    t.appendChild(tt);
    if (a.missing) {
      t.appendChild(el('div', 'ts', 'No recent METAR from this station.'));
    } else {
      var wind = a.windVar ? 'variable' : (a.windDir != null ? String(Math.round(a.windDir)).padStart(3, '0') + '°' : '–');
      wind += ' ' + (a.windKt != null ? a.windKt : '–') + (a.gustKt ? 'G' + a.gustKt : '') + ' kt';
      var cl = (a.clouds || []).filter(function (x) { return x.cover && x.cover !== 'CLR' && x.cover !== 'SKC'; }).map(function (x) { return x.cover + (x.baseFt != null ? ' ' + x.baseFt.toLocaleString('en-US') : ''); }).join(', ') || 'clear';
      var lines = [
        'Wind ' + wind + ' · vis ' + (a.visSm != null ? a.visSm + ' SM' : '–'),
        'Sky ' + cl + (a.wx ? ' · ' + a.wx : ''),
        'Temp ' + (a.tempC != null ? Math.round(a.tempC) : '–') + ' / dew ' + (a.dewC != null ? Math.round(a.dewC) : '–') + ' °C' + (a.altimHpa != null ? ' · altimeter ' + (a.altimHpa * 0.0295300).toFixed(2) + ' inHg' : ''),
      ];
      if (a.alt) lines.push('Density altitude ' + a.alt.densityAltFt.toLocaleString('en-US') + ' ft · field ' + a.alt.elevFt.toLocaleString('en-US') + ' ft');
      if (a.obsTime) lines.push('Observed ' + ago(new Date(a.obsTime).toISOString()));
      lines.forEach(function (x) { var n = el('div', 'ts', x); n.style.marginTop = '6px'; t.appendChild(n); });
      if (openStation === a.id) {
        if (a.raw) t.appendChild(el('div', 'wx-raw', a.raw));
        if (a.taf) t.appendChild(el('div', 'wx-raw', a.taf));
      }
    }
    if (a.missing && openStation === a.id && a.taf) t.appendChild(el('div', 'wx-raw', a.taf));
    box.appendChild(t);
  }

  function renderWeather() {
    var box = $('wxBody');
    var d = lastWeather;
    $('wxTitle').textContent = d ? d.place : 'Weather';
    var u = $('wxUnits'); u.textContent = '';
    [['c', '°C'], ['f', '°F']].forEach(function (x) {
      var b = el('button', 'wx-chip' + (wxUnits === x[0] ? ' on' : ''), x[1]);
      b.type = 'button';
      b.addEventListener('click', function () { wxUnits = x[0]; try { localStorage.setItem(UNITS_KEY, wxUnits); } catch (e) {} syncPushPrefs(); renderWeather(); renderQuick(); });
      u.appendChild(b);
    });
    box.textContent = '';
    if (!d) {
      var n;
      if (getPin()) n = loadingNote('Loading the weather…');
      else { n = tile('wide tile-note'); n.textContent = 'Enter your PIN on the Lights tab first.'; }
      box.appendChild(n); return;
    }
    var c = d.current, f = d.daily && d.daily[0];

    if (c) {
      var hero = tile('wide wx-hero'); hero.style.cursor = 'default';
      var sv = wxSeverity(); dotGlow(hero, sv ? sv.level : 0);
      hero.appendChild(el('div', 'tl', 'Now · updated ' + ago(new Date(d.fetchedAt).toISOString())));
      var heat = heatNow();
      hero.appendChild(el('div', 'wx-temp' + (heat && heat.hot ? ' hot' : ''), tdeg(c.temp)));
      hero.appendChild(el('div', 'wx-line', wxKind(c.code)[0] + ' · feels like ' + tdeg(c.feels)));
      if (f) hero.appendChild(el('div', 'wx-dim', 'High ' + tdeg(f.max) + ' · Low ' + tdeg(f.min)));
      var ic = wxIcon(c.code, c.isDay, 'wx-ico'); hero.appendChild(ic);
      box.appendChild(hero);

      var ht = tile('wide' + (heat && heat.hot ? ' wx-heat' : '')); ht.style.cursor = 'default';
      ht.appendChild(el('div', 'tl', 'Heat alert'));
      if (heat && heat.hot) ht.appendChild(el('div', 'tt', 'Feels like ' + tdeg(heat.peak) + (heat.at ? ' around ' + h12(heat.at) : ' now')));
      else ht.appendChild(el('div', 'tt', 'No extreme heat in the next 12 hours')), ht.lastChild.style.maxWidth = 'none';
      var row = el('div', 'wx-dim', 'Alert when feels like reaches ' + tdeg(heatC));
      var st = el('span', 'wx-step');
      [['−', -1], ['+', 1]].forEach(function (x) {
        var b = el('button', '', x[0]); b.type = 'button';
        b.addEventListener('click', function () { heatC = Math.max(25, Math.min(55, heatC + x[1])); try { localStorage.setItem(HEAT_KEY, String(heatC)); } catch (e) {} syncPushPrefs(); renderWeather(); renderQuick(); });
        st.appendChild(b);
      });
      row.appendChild(st);
      ht.appendChild(row);
      box.appendChild(ht);
    } else if (d.errors && d.errors.forecast) {
      var en = tile('wide tile-note'); en.textContent = 'Forecast unavailable: ' + d.errors.forecast; box.appendChild(en);
    }

    if (d.hourly && d.hourly.length) {
      var hr = tile('wide'); hr.style.cursor = 'default';
      hr.appendChild(el('div', 'tl', 'Next 24 hours'));
      var strip = el('div', 'wx-hours');
      d.hourly.forEach(function (h, i) {
        var col = el('div', 'wx-h');
        col.appendChild(el('div', 'hh', i === 0 ? 'Now' : h12(h.t)));
        var hh = parseInt(String(h.t).slice(11, 13), 10);
        col.appendChild(wxIcon(h.code, hh >= 6 && hh < 18));
        col.appendChild(el('div', 'ht', tdeg(i === 0 && c && c.temp != null ? c.temp : h.temp)));
        col.appendChild(el('div', 'hr', h.rain != null && h.rain >= 20 ? h.rain + '%' : ''));
        strip.appendChild(col);
      });
      hr.appendChild(strip);
      box.appendChild(hr);
    }

    if (c) {
      var dirTxt = c.windDir != null ? ' ' + compass(c.windDir) : '';
      box.appendChild(statTile('Humidity', c.humidity == null ? '–' : Math.round(c.humidity) + '%', null));
      box.appendChild(statTile('Wind', wspd(c.windKmh), (c.gustKmh != null ? 'gusts ' + wspd(c.gustKmh) : '') + dirTxt, false, sevWind(c.gustKmh)));
      box.appendChild(statTile('UV index', c.uv == null ? '–' : String(Math.round(c.uv * 10) / 10), uvLabel(c.uv) + (f && f.uvMax != null ? ' · max ' + Math.round(f.uvMax) : ''), false, sevUV(c.uv)));
      if (d.air) box.appendChild(statTile('Air quality', d.air.aqi == null ? '–' : String(Math.round(d.air.aqi)), aqiLabel(d.air.aqi), d.air.aqi > 100, sevAQI(d.air.aqi)));
      else box.appendChild(statTile('Air quality', '–', d.errors && d.errors.air ? 'unavailable' : null));
      if (f && f.sunrise) box.appendChild(statTile('Sunrise', fmt12(String(f.sunrise).slice(11, 16)), 'Pacific'));
      if (f && f.sunset) box.appendChild(statTile('Sunset', fmt12(String(f.sunset).slice(11, 16)), 'Pacific'));
    }

    if (d.daily && d.daily.length) {
      var dl = tile('wide'); dl.style.cursor = 'default';
      dl.appendChild(el('div', 'tl', d.daily.length + '-day forecast'));
      var lo = Math.min.apply(null, d.daily.map(function (x) { return x.min; })), hi = Math.max.apply(null, d.daily.map(function (x) { return x.max; }));
      d.daily.forEach(function (x, i) {
        var r = el('div', 'wx-day');
        r.appendChild(el('span', '', i === 0 ? 'Today' : new Date(x.date + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short' })));
        r.appendChild(wxIcon(x.code, true));
        r.appendChild(el('span', 'dr', x.rain != null && x.rain >= 20 ? x.rain + '%' : ''));
        var rg = el('div', 'wx-rng');
        rg.appendChild(el('span', 'lo', tdeg(x.min)));
        var bar = el('div', 'wx-bar'), fill = document.createElement('i');
        var span = Math.max(1, hi - lo);
        fill.style.left = ((x.min - lo) / span * 100) + '%';
        fill.style.right = ((hi - x.max) / span * 100) + '%';
        bar.appendChild(fill); rg.appendChild(bar);
        rg.appendChild(el('span', 'hi', tdeg(x.max)));
        r.appendChild(rg);
        dl.appendChild(r);
      });
      box.appendChild(dl);
    }

    // Aviation weather (always aviation units: C, knots, statute miles, inHg)
    box.appendChild(el('div', 'wx-h2', 'Aviation weather'));
    if (d.aviation) {
      d.aviation.forEach(function (a) { avCard(box, a); });
      if (d.aviationSpare && d.aviationSpare.length) {
        box.appendChild(el('div', 'wx-h2', 'Backup airports'));
        box.appendChild(el('div', 'wx-note', 'One or more of your main airports has no fresh report, so these nearby ones are shown instead.'));
        d.aviationSpare.forEach(function (a) { avCard(box, a); });
      }
    } else {
      var an = tile('wide tile-note'); an.textContent = 'Airport weather unavailable' + (d.errors && d.errors.aviation ? ': ' + d.errors.aviation : '.'); box.appendChild(an);
    }
    box.appendChild(el('div', 'wx-note', 'Tap an airport for the raw METAR and TAF. Times in the raw reports are Zulu (UTC). For information only, not for flight planning. Get an official briefing before flying.'));
  }

  /* Read-only view of the live state (used by the boot screen and the live terminal). Nothing here changes anything. */
  window.dashSnapshot = function () {
    var s = effective(state.sessionPct, state.sessionResetAt), w = effective(state.weeklyPct, state.weeklyResetAt), c = agCounts(), ht = healthToday();
    return {
      pin: !!getPin(),
      online: navigator.onLine !== false,
      ping: srvPing ? srvPing.state : '',
      pingMs: srvPing ? srvPing.ms : 0,
      server: lastServer ? { errors: lastServer.errors || 0, uptimeSec: lastServer.uptimeSec } : null,
      railway: lastServer && lastServer.railway ? { used: lastServer.railway.used, included: lastServer.railway.included } : null,
      lights: { total: lights.length, on: lights.filter(function (l) { return l.on && l.available; }).length, reachable: lights.filter(function (l) { return l.available; }).length },
      usage: { session: Math.round(s.pct), week: Math.round(w.pct), alertAt: ALERT_AT },
      agents: { working: c.working, waiting: c.waiting, total: agentList.length },
      weatherAt: lastWeather ? lastWxAt : 0,
      health: lastHealth ? { steps: ht && ht.steps != null ? ht.steps : null } : null,
      logTotal: lastLog ? lastLog.total : null,
      push: pushOn()
    };
  };
  window.dashApi = function (path, opts) { return api(path, Object.assign({ quiet: true }, opts || {})); }; // for livefeed.js: no System map pulse for its own polling
  window.dashIsland = island;
  window.dashPin = function () { return faceOn() && !memPin ? '' : getPin(); };
  window.dashPull = function () { // something changed on the server (for example Claude updated a car): reload what Home shows
    if (!getPin() || (faceOn() && !memPin)) return;
    loadCars(true); loadAgents(); refreshQuick();
    if (window.dashSysRefresh) window.dashSysRefresh();
  };
  window.dashRefresh = function () { // reloads what Home shows
    if (!getPin() || (faceOn() && !memPin)) return;
    refreshQuick();
    pingServer();
    if (Date.now() - lastWxAt > 5 * 60 * 1000) loadWeather(false);
  };

  var tilePoll = null;
  // Server health dot: ping the public /healthz (not counted in the request stats). green = fast, yellow = slow, red = no answer
  var srvPing = null;
  async function pingServer() {
    var t0 = Date.now(), st = 'off', ms = 0, to = null;
    try {
      var ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
      if (ac) to = setTimeout(function () { ac.abort(); }, 8000);
      var r = await fetch('/healthz', { cache: 'no-store', signal: ac ? ac.signal : undefined });
      ms = Date.now() - t0;
      st = r.ok ? (ms > 1500 ? 'lag' : 'ok') : 'off';
    } catch (e) { st = 'off'; }
    if (to) clearTimeout(to);
    var changed = !srvPing || srvPing.state !== st;
    srvPing = { state: st, ms: ms };
    if (changed && lights.length) renderQuick();
  }

  function startTilePoll() {
    clearInterval(tilePoll);
    tilePoll = setInterval(function () {
      if (document.hidden) return;
      if ($('view-home').classList.contains('active')) { refreshQuick(); pingServer(); }
      if ($('view-stats').classList.contains('active')) loadServer();
      if ($('view-main').classList.contains('active')) loadRail(); // the Railway pill, every 5 minutes
      pullUsage();
      if (Date.now() - lastWxAt > 5 * 60 * 1000 && ['view-home', 'view-weather', 'view-main', 'view-wx'].some(function (v) { return $(v).classList.contains('active'); })) loadWeather(false);
    }, 30000);
  }
  renderQuick();
  pingServer();
  renderStats(getPin() ? undefined : null);
  pullUsage();
  loadWeather(false);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { pullUsage(); pingServer(); } });
  refreshQuick().then(function () { loadServer(); });
  startTilePoll();

  if (faceOn()) { showLock(); unlockFace(true); }

  /* ---------- Slim HOME app (for now) ----------
     Luis wants the app to be just the main page (Room, Automations, Energy, Scenes) and the Lights pages,
     with no tab bar. Every other page is still here, only hidden. Set LIGHTS_ONLY to false to bring the full app back. */
  var LIGHTS_ONLY = true;
  if (LIGHTS_ONLY) { document.documentElement.classList.add('lights-only'); showMain(); }

  /* ---------- offline support ---------- */
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () { navigator.serviceWorker.register('/sw.js').catch(function () {}); });
  }

  /* ---------- pick up a new deploy ----------
     A Home Screen app on iPhone resumes the old page when you switch back to it.
     When the app comes back on screen, compare the server's version (the number in sw.js)
     with the one this page started with, and reload if it changed. */
  var pageVersion = null;
  function serverVersion() {
    return fetch('/sw.js', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.text() : ''; })
      .then(function (t) { var m = /usage-v(\d+)/.exec(t); return m ? m[1] : null; })
      .catch(function () { return null; });
  }
  serverVersion().then(function (v) { pageVersion = v; });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) return;
    serverVersion().then(function (v) {
      if (!v) return;
      if (!pageVersion) { pageVersion = v; return; }
      if (v === pageVersion) return;
      var last = Number(sessionStorage.getItem('update-reload') || 0);
      if (Date.now() - last < 60000) return; // never loop
      sessionStorage.setItem('update-reload', String(Date.now()));
      location.reload();
    });
  });
})();
