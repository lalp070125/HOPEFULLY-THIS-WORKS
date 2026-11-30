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

  var bootId = null, after = 0, first = true, offline = false, polling = false, timer = null, workUntil = 0, lines = {}, count = 0;
  function setState(kind, text) {
    st.className = 'lf-st ' + kind; st.textContent = '● ' + text;
    if (logo) logo.classList.toggle('lf-busy', kind === 'busy');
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
  var pullTimer = null;
  function schedule(ms) { clearTimeout(timer); timer = setTimeout(poll, ms); }
  async function poll() {
    if (polling) return;
    if (document.hidden) { schedule(5000); return; }
    polling = true;
    var next = 5000;
    try {
      if (!snap().pin) { setState('idle', 'sign in'); next = 4000; return; }
      var r = await api('/api/activity' + (bootId ? '?boot=' + bootId + '&after=' + after : ''));
      if (r.status === 401) { setState('idle', 'locked'); next = 4000; return; }
      if (r.status !== 200) { // the server is down or restarting (the host answers with 5xx while it starts)
        if (!offline) { offline = true; addLine({ id: 'l' + Date.now(), at: Date.now(), kind: 'link', text: r.status ? 'server answered ' + r.status + ' · restarting?' : 'server unreachable · retrying' }); }
        setState('off', 'offline'); next = 3000; return;
      }
      var d = r.data;
      if (offline) { offline = false; addLine({ id: 'l' + Date.now(), at: Date.now(), kind: 'link', text: 'connection restored' }); }
      if (bootId && d.boot.id !== bootId) lines = {}; // the server restarted: its numbering starts over
      bootId = d.boot.id; after = d.seq;
      up.textContent = '· up ' + dur(d.uptimeSec) + ' · ' + (d.version || '');
      var pulled = false, said = null;
      d.events.forEach(function (e) {
        addLine(e, first);
        if (!first && e.kind === 'claude') { workUntil = Date.now() + 6000; said = e; if (e.text !== 'connector connected') pulled = true; }
        if (!first && (e.kind === 'app')) workUntil = Date.now() + 3000;
      });
      first = false;
      if (said && window.dashIsland) try { window.dashIsland('Claude', said.text, '#d9c7ff'); } catch (e) {}
      if (pulled && window.dashPull) { clearTimeout(pullTimer); pullTimer = setTimeout(function () { try { window.dashPull(); } catch (e) {} }, 250); }
      var busy = d.busy && d.busy.length;
      if (busy) { setState('busy', d.busy[0].label); workUntil = Math.max(workUntil, Date.now() + 2500); }
      else if (Date.now() < workUntil) setState('busy', said ? said.text.split(' · ')[0] : 'working');
      else setState('idle', 'live');
      next = Date.now() < workUntil ? 2000 : 5000;
    } finally { polling = false; schedule(next); }
  }
  box.addEventListener('click', function () { clearTimeout(timer); poll(); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { clearTimeout(timer); poll(); } });
  window.addEventListener('online', function () { clearTimeout(timer); poll(); });
  schedule(window.dashBooting ? 2500 : 300);
})();
