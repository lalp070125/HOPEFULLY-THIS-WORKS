'use strict';
/* Two things that show what the server is doing:
   1. The boot screen at launch: a terminal that checks the server, your PIN, and each data source for real.
      If the server is restarting (for example after an update) it waits and says so.
   2. The live terminal on Home: a feed of server activity (restarts, what Claude changes through the connector,
      changes made from this phone, background checks), with a status light that shows when something is running. */
(function () {
  var api = window.dashApi;
  if (!api) return;
  var TZ = 'America/Tijuana';
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function clock(ms) { return new Date(ms).toLocaleTimeString('en-GB', { timeZone: TZ, hour12: false }); }
  function dur(sec) {
    sec = Math.max(0, Math.round(sec));
    if (sec < 90) return sec + 's';
    var m = Math.floor(sec / 60); if (m < 90) return m + 'm';
    var h = Math.floor(m / 60); if (h < 48) return h + 'h ' + (m % 60) + 'm';
    return Math.floor(h / 24) + 'd ' + (h % 24) + 'h';
  }
  function snap() { try { return window.dashSnapshot ? window.dashSnapshot() : {}; } catch (e) { return {}; } }

  var KIND = { boot: '#a8ee8c', claude: '#d9c7ff', app: '#a7d9f3', bg: '#8a978f', alert: '#ffcc1a', error: '#ff6b5e', link: '#ff6b5e' };

  /* ---------------- boot screen ---------------- */
  var bootEl = document.getElementById('boot'), btBody = document.getElementById('btBody');
  var BOOT_KEY = 'claude-usage-boot', SEEN_KEY = 'claude-usage-booted';
  function bootAllowed() {
    try { if (localStorage.getItem(BOOT_KEY) === '0') return false; } catch (e) {}
    try { if (sessionStorage.getItem(SEEN_KEY)) return false; } catch (e) {}
    return !!snap().pin; // no PIN yet, or locked behind Face ID: the app shows its own screen
  }
  function closeBoot() {
    window.dashBooting = false;
    if (!bootEl || bootEl.hidden) return;
    bootEl.classList.add('out');
    setTimeout(function () { bootEl.hidden = true; }, 380);
    if (window.dashPull) try { window.dashPull(); } catch (e) {}
  }

  var SPIN = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
  var spinners = [], spinAt = 0, spinTimer = null;
  function spinTick() { spinAt++; spinners.forEach(function (m) { m.textContent = reduced ? '…' : SPIN[spinAt % SPIN.length]; }); }
  function line(label) {
    var row = el('div', 'bt-l info'), m = el('span', 'm', '…'), k = el('span', 'k', label), d = el('span', 'd', '');
    row.appendChild(m); row.appendChild(k); row.appendChild(d);
    btBody.appendChild(row);
    spinners.push(m);
    return {
      detail: function (t) { d.textContent = t; },
      done: function (tone, t) {
        spinners = spinners.filter(function (x) { return x !== m; });
        row.className = 'bt-l ' + tone + (label === 'ready' ? ' ready' : '');
        m.textContent = tone === 'ok' ? '✓' : tone === 'warn' ? '!' : tone === 'fail' ? '✗' : '·';
        d.textContent = t || '';
      }
    };
  }

  var SKIP = {};
  async function runBoot() {
    var t0 = Date.now(), skipped = false;
    window.dashBooting = true;
    bootEl.addEventListener('click', function () { skipped = true; });
    spinTimer = setInterval(spinTick, 90);
    function chk() { if (skipped) throw SKIP; }
    async function nap(ms) { var end = Date.now() + ms; while (Date.now() < end) { chk(); await sleep(40); } }
    var p = el('div', 'bt-p'); p.appendChild(el('b', '', '$')); p.appendChild(document.createTextNode('jarvis boot'));
    btBody.appendChild(p);
    try {
      await nap(140);
      // 1. is the server up? A restart after an update can take a minute, so keep trying.
      var l1 = line('server'), up = false, started = Date.now(), ms = 0;
      while (!up) {
        chk();
        var s = Date.now(), ctl = new AbortController(), to = setTimeout(function () { ctl.abort(); }, 4000);
        try { var r = await fetch('/healthz', { cache: 'no-store', signal: ctl.signal }); if (r.ok) { up = true; ms = Date.now() - s; } } catch (e) {}
        clearTimeout(to);
        if (up) break;
        var waited = Math.round((Date.now() - started) / 1000);
        if (waited > 60) break;
        l1.detail('not answering · server may be restarting · ' + waited + 's');
        await nap(1500);
      }
      if (!up) { l1.done('fail', 'no answer after 60s · opening anyway'); throw SKIP; }
      var wait = Math.round((Date.now() - started) / 1000);
      l1.done(wait >= 3 ? 'warn' : 'ok', wait >= 3 ? 'back after ' + wait + 's' : 'reachable · ' + ms + 'ms');
      await nap(110);

      // 2. who is it, how long has it been up
      var l2 = line('status');
      var st = await api('/api/activity');
      chk();
      if (st.status === 401) { l2.done('warn', 'PIN not accepted · open the Lights tab'); throw SKIP; }
      if (st.status !== 200) { l2.done('fail', 'server answered ' + st.status); throw SKIP; }
      var d = st.data || {};
      l2.done(d.uptimeSec < 300 ? 'warn' : 'ok', (d.uptimeSec < 300 ? 'restarted ' + dur(d.uptimeSec) + ' ago' : 'up ' + dur(d.uptimeSec)) + ' · ' + (d.version || ''));
      await nap(110);

      // 3. every data source, asked at the same time and reported in order
      var calls = [
        ['lights', api('/api/lights'), function (x) { var ls = x.lights || []; return ls.length + ' found · ' + ls.filter(function (l) { return l.on; }).length + ' on'; }],
        ['agents', api('/api/agents'), function (x) { var n = (x.agents || []).length; return n ? n + ' reporting' : 'none reporting'; }],
        ['cars', api('/api/cars'), function (x) { var n = (x.cars || []).length; return n ? n + ' tracked · ' + x.summary.active + ' active' : 'none yet'; }],
        ['weather', api('/api/weather'), function () { return 'loaded'; }]
      ];
      for (var i = 0; i < calls.length; i++) {
        var li = line(calls[i][0]), slow = setTimeout((function (l) { return function () { l.detail('waiting…'); }; })(li), 1800);
        var res = await calls[i][1];
        clearTimeout(slow); chk();
        if (res.status === 200) li.done('ok', calls[i][2](res.data || {}));
        else li.done('warn', (res.data && res.data.error) || 'unavailable (' + res.status + ')');
        await nap(90);
      }

      // 4. what happened while the app was closed
      var recent = (d.events || []).filter(function (e) { return e.kind !== 'boot'; }).slice(-2);
      for (var j = 0; j < recent.length; j++) {
        var lr = line('recent'); lr.done('info', recent[j].kind + ' · ' + recent[j].text + ' · ' + dur((d.now - recent[j].at) / 1000) + ' ago');
        await nap(90);
      }
      await nap(Math.max(0, 1500 - (Date.now() - t0)));
      var lz = line('ready'); lz.done('ok', 'in ' + ((Date.now() - t0) / 1000).toFixed(1) + 's');
      await nap(550);
    } catch (e) { if (e !== SKIP) { try { console.error(e); } catch (e2) {} } }
    clearInterval(spinTimer);
    try { sessionStorage.setItem(SEEN_KEY, '1'); } catch (e) {}
    closeBoot();
  }

  if (bootEl && btBody && bootAllowed()) runBoot();
  else { window.dashBooting = false; if (bootEl) bootEl.hidden = true; }

  /* ---------------- live terminal on Home ---------------- */
  var mount = document.getElementById('liveTerm');
  if (!mount) return;
  var logo = document.querySelector('#view-home .logo');
  var box = el('div', 'term lf'), bar = el('div', 'term-bar'), st = el('b', 'lf-st idle', '● live'), body = el('div', 'lf-body');
  bar.appendChild(el('i')); bar.appendChild(el('i')); bar.appendChild(el('i')); bar.appendChild(st);
  var head = el('div', 'lf-head'), up = el('span', 'up', '');
  head.appendChild(document.createTextNode('$ tail -f activity '));
  head.appendChild(up);
  var prompt = el('div', 't-turn'); prompt.appendChild(el('span', 't-p', '$')); prompt.appendChild(el('span', 't-cur'));
  body.appendChild(head); body.appendChild(prompt);
  box.appendChild(bar); box.appendChild(body); mount.appendChild(box);

  var bootId = null, startedAt = 0, after = 0, first = true, offline = false, polling = false, timer = null, lines = {}, count = 0;
  var workUntil = 0, workLabel = 'working', lastBusy = [], stateTimer = null, streamUp = false, connecting = false, streamCtl = null, lastMsgAt = 0, streamFails = 0, hiddenAbort = false;

  /* The status light: offline, running (from the server's in-flight list or a recent Claude/phone change), or idle. */
  function renderState() {
    clearTimeout(stateTimer);
    var now = Date.now();
    if (offline) { st.className = 'lf-st off'; st.textContent = '● offline'; }
    else if (lastBusy.length || now < workUntil) { st.className = 'lf-st busy'; st.textContent = '● ' + (lastBusy.length ? lastBusy[0].label.replace(/^claude · /, '') : workLabel); }
    else { st.className = 'lf-st idle'; st.textContent = '● live'; }
    if (logo) logo.classList.toggle('lf-busy', st.className.indexOf('busy') > 0);
    if (!lastBusy.length && now < workUntil) stateTimer = setTimeout(renderState, workUntil - now + 30);
  }
  function addLine(e, quiet) {
    var color = KIND[e.kind] || '#8a978f', txt = e.text + (e.n > 1 ? ' ×' + e.n : '');
    var row = e.replaces && lines[e.replaces];
    if (row) { row.x.textContent = txt; row.t.textContent = clock(e.at); if (e.ms != null) row.ms.textContent = ' · ' + e.ms + 'ms'; lines[e.id] = row; return; }
    var r = el('div', 'lf-l' + (quiet ? '' : ' new')), t = el('span', 't', clock(e.at)), k = el('span', 'k', e.kind), x = el('span', 'x', txt), ms = el('span', 'ms', e.ms != null ? ' · ' + e.ms + 'ms' : '');
    k.style.color = color;
    r.appendChild(t); r.appendChild(k); r.appendChild(x); r.appendChild(ms);
    body.insertBefore(r, prompt);
    lines[e.id] = { x: x, t: t, ms: ms };
    if (++count > 40) { var old = body.querySelector('.lf-l'); if (old) old.remove(); count--; }
    body.scrollTop = body.scrollHeight;
  }
  function uptimeText(version) { up.textContent = '· up ' + dur((Date.now() - startedAt) / 1000) + (version ? ' · ' + version : ''); up.dataset.v = version || up.dataset.v || ''; }
  setInterval(function () { if (startedAt && !document.hidden) uptimeText(up.dataset.v); }, 10000);

  var pullTimer = null;
  /* One new event, whether it came down the stream or from a poll. */
  function onEvent(e, quiet) {
    addLine(e, quiet);
    if (quiet) return;
    if (e.kind === 'claude') {
      workUntil = Date.now() + 5000; workLabel = e.text.split(' · ')[0];
      if (window.dashIsland && !document.hidden) try { window.dashIsland('Claude', e.text, '#d9c7ff'); } catch (x) {}
      if (e.text !== 'connector connected' && window.dashPull) { clearTimeout(pullTimer); pullTimer = setTimeout(function () { try { window.dashPull(); } catch (x) {} }, 100); }
    } else if (e.kind === 'app') workUntil = Date.now() + 2500;
    renderState();
  }
  /* The server's first answer (stream hello or one poll): its identity, recent history, what is running. */
  function onSnapshot(d) {
    if (offline) { offline = false; addLine({ id: 'l' + Date.now(), at: Date.now(), kind: 'link', text: 'connection restored' }); }
    if (bootId && d.boot.id !== bootId) lines = {}; // the server restarted: its numbering starts over
    bootId = d.boot.id; startedAt = d.boot.startedAt; after = d.seq;
    uptimeText(d.version);
    d.events.forEach(function (e) { onEvent(e, first); });
    first = false;
    lastBusy = d.busy || [];
    renderState();
  }
  function goOffline(text) {
    if (!offline) { offline = true; addLine({ id: 'l' + Date.now(), at: Date.now(), kind: 'link', text: text }); }
    lastBusy = []; renderState();
  }

  /* ---- fast path: one open connection, the server writes each event the moment it happens ---- */
  async function connectStream() {
    if (connecting || streamUp || document.hidden || streamFails >= 3) return; // after 3 attempts without a hello (a proxy that buffers), polling carries on alone
    var pin = window.dashPin ? window.dashPin() : '';
    if (!pin || !window.ReadableStream || !window.TextDecoder) return;
    connecting = true;
    streamCtl = new AbortController();
    var ctl = streamCtl, buf = '', dec = new TextDecoder(), seenHello = false;
    var t0 = Date.now(), watchdog = setInterval(function () { if (Date.now() - lastMsgAt > 25000 || (!seenHello && Date.now() - t0 > 6000)) ctl.abort(); }, 1000); // the server pings every 15 s and says hello at once
    try {
      lastMsgAt = Date.now();
      var r = await fetch('/api/activity/stream' + (bootId ? '?boot=' + bootId + '&after=' + after : ''), { headers: { 'x-pin': pin }, signal: ctl.signal, cache: 'no-store' });
      if (r.status !== 200 || !r.body) return;
      var rd = r.body.getReader();
      while (true) {
        var chunk = await rd.read();
        if (chunk.done) break;
        lastMsgAt = Date.now();
        buf += dec.decode(chunk.value, { stream: true });
        var cut;
        while ((cut = buf.indexOf('\n\n')) >= 0) {
          var raw = buf.slice(0, cut); buf = buf.slice(cut + 2);
          if (raw.indexOf('data: ') !== 0) continue;
          var m; try { m = JSON.parse(raw.slice(6)); } catch (x) { continue; }
          if (m.t === 'hello') { seenHello = true; streamUp = true; streamFails = 0; clearTimeout(timer); onSnapshot(m); }
          else if (m.t === 'event') { after = Math.max(after, m.e.id); onEvent(m.e, false); }
          else if (m.t === 'busy') { lastBusy = m.busy || []; renderState(); }
        }
      }
    } catch (e) { /* dropped or aborted: handled below */ }
    finally {
      clearInterval(watchdog);
      var was = streamUp;
      streamUp = false; connecting = false;
      if (!seenHello) streamFails++;
      if (hiddenAbort) hiddenAbort = false; // the phone put the app in the background: not an error
      else if (was) goOffline('stream dropped · reconnecting');
      schedule(600); // check the server right away; poll() brings the stream back when it answers
    }
  }

  /* ---- fallback and recovery: ask once; if the server answers, open the stream ---- */
  function schedule(ms) { clearTimeout(timer); timer = setTimeout(poll, ms); }
  async function poll() {
    if (polling || streamUp) return;
    if (document.hidden) { schedule(5000); return; }
    polling = true;
    var next = 4000;
    try {
      if (!snap().pin) { st.className = 'lf-st idle'; st.textContent = '● sign in'; return; }
      var r = await api('/api/activity' + (bootId ? '?boot=' + bootId + '&after=' + after : ''));
      if (r.status === 401) { st.className = 'lf-st idle'; st.textContent = '● locked'; return; }
      if (r.status !== 200) { goOffline(r.status ? 'server answered ' + r.status + ' · restarting?' : 'server unreachable · retrying'); next = 2000; return; }
      onSnapshot(r.data);
      next = 5000; // stream not available (or about to open): keep checking
      connectStream();
    } finally { polling = false; if (!streamUp) schedule(next); }
  }
  box.addEventListener('click', function () { if (!streamUp) { clearTimeout(timer); poll(); } });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { if (streamCtl && streamUp) { hiddenAbort = true; streamCtl.abort(); } return; } // phones suspend background connections anyway
    clearTimeout(timer); poll();
  });
  window.addEventListener('online', function () { clearTimeout(timer); poll(); });
  schedule(window.dashBooting ? 2500 : 200);
})();
