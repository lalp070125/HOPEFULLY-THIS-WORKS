/* System page: Tasks for Claude + Server buttons. Mounts into #view-system under its title. */
(function () {
  'use strict';
  var root = document.getElementById('view-system');
  if (!root) return;
  var tasks = [], timer = null, busy = {}, connected = false;
  var tz = 'America/Tijuana';

  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function api(path, opts) { return window.dashApi ? window.dashApi(path, opts) : Promise.resolve({ status: 0, data: {} }); }
  function active() { return root.classList.contains('active'); }
  function fmt(ms) { try { return new Date(ms).toLocaleString('en-US', { timeZone: tz, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch (e) { return ''; } }
  function ago(ms) {
    var s = Math.max(0, Math.round((Date.now() - ms) / 1000));
    if (s < 60) return 'just now';
    if (s < 3600) return Math.round(s / 60) + ' min ago';
    if (s < 86400) return Math.round(s / 3600) + ' h ago';
    return Math.round(s / 86400) + ' d ago';
  }

  /* ---------- layout ---------- */
  var wrap = el('div', 'sp'), tasksBox = el('div'), listEl = el('div', 'sp-list'), msgEl = el('div', 'sp-msg');
  var h1 = el('div', 'ag-h', 'Tasks for Claude');
  var form = el('form', 'sp-add');
  var input = el('input'); input.type = 'text'; input.placeholder = 'Something for Claude to do…'; input.maxLength = 400; input.setAttribute('aria-label', 'New task'); input.enterKeyHint = 'send'; input.autocomplete = 'off';
  var addBtn = el('button', 'sp-btn pri', 'Add'); addBtn.type = 'submit';
  form.appendChild(input); form.appendChild(addBtn);
  var hint = el('div', 'ag-hint', '');
  function setHint() { hint.textContent = connected ? 'Tasks go straight to Claude. Its answer shows up under the task.' : 'Not connected to Claude yet. Set it up (see SETUP-CLAUDE.md), or tell Claude in a chat: "check my dashboard tasks".'; }
  setHint();
  tasksBox.appendChild(h1); tasksBox.appendChild(form); tasksBox.appendChild(msgEl); tasksBox.appendChild(listEl); tasksBox.appendChild(hint);

  var srv = el('div', 'sp-srv');
  srv.appendChild(el('div', 'ag-h', 'Server'));
  var btns = el('div', 'sp-btns'), srvMsg = el('div', 'sp-msg'), backInfo = el('div', 'ag-hint', '');
  function mk(label, fn, key) {
    var b = el('button', 'sp-btn', label); b.type = 'button';
    b.addEventListener('click', function () {
      if (busy[key]) return;
      busy[key] = true; b.disabled = true;
      Promise.resolve(fn()).then(function () { busy[key] = false; b.disabled = false; }, function () { busy[key] = false; b.disabled = false; });
    });
    btns.appendChild(b); return b;
  }
  function say(t, bad) { srvMsg.textContent = t; srvMsg.className = 'sp-msg' + (bad ? ' bad' : ' ok'); }
  mk('Back up now', function () {
    say('Backing up…');
    return api('/api/backup/now', { method: 'POST', body: {} }).then(function (r) {
      if (r.status === 200 && r.data.ok) { say('Saved ' + fmt(Date.now())); showBackup(r.data.backups); }
      else say(r.data.error || 'Backup failed', true);
    });
  }, 'backup');
  mk('Send test alert', function () {
    say('Sending…');
    return api('/api/push/test', { method: 'POST', body: {} }).then(function (r) {
      if (r.status === 200) say('Sent. Check your phone.');
      else if (r.status === 409) say('No phone is set up for alerts yet.', true);
      else say(r.data.error || 'The alert was rejected', true);
    });
  }, 'push');
  mk('Refresh all', function () {
    if (window.dashPull) window.dashPull();
    return load().then(function () { say('Refreshed ' + fmt(Date.now())); });
  }, 'refresh');
  srv.appendChild(btns); srv.appendChild(srvMsg); srv.appendChild(backInfo);

  var title = root.querySelector('.title');
  wrap.appendChild(tasksBox); wrap.appendChild(srv);
  root.appendChild(wrap);

  function showBackup(b) {
    if (!b) return;
    backInfo.textContent = b.last && b.last.at ? 'Last backup: ' + fmt(b.last.at) + ' · ' + b.count + ' kept' : 'No backup yet.';
  }

  /* ---------- tasks ---------- */
  function note(t, bad) { msgEl.textContent = t || ''; msgEl.className = 'sp-msg' + (t ? (bad ? ' bad' : ' ok') : ''); }

  function row(t) {
    var c = el('div', 'ag-card sp-task ' + t.status);
    var top = el('div', 'sp-top');
    top.appendChild(el('span', 'ag-dot ' + (t.status === 'working' ? 'working' : t.status === 'done' ? 'done' : 'waiting')));
    var tx = el('div', 'sp-text', t.text); top.appendChild(tx);
    var ok = el('button', 'sp-ico', t.status === 'done' ? '↺' : '✓'); ok.type = 'button';
    ok.setAttribute('aria-label', t.status === 'done' ? 'Reopen task' : 'Mark done');
    ok.addEventListener('click', function () { send({ id: t.id, status: t.status === 'done' ? 'open' : 'done' }); });
    var del = el('button', 'sp-ico del', '×'); del.type = 'button'; del.setAttribute('aria-label', 'Delete task');
    var armed = false, tm;
    del.addEventListener('click', function () {
      if (!armed) { armed = true; del.textContent = 'Delete?'; del.classList.add('armed'); tm = setTimeout(function () { armed = false; del.textContent = '×'; del.classList.remove('armed'); }, 3000); return; }
      clearTimeout(tm);
      api('/api/tasks?id=' + encodeURIComponent(t.id), { method: 'DELETE' }).then(load);
    });
    top.appendChild(ok); top.appendChild(del); c.appendChild(top);
    var meta = t.status === 'working' ? (t.session ? 'Sent to Claude ' + ago(t.updatedAt) : 'Claude is on it') : t.status === 'done' ? 'Done ' + ago(t.updatedAt) : 'Added ' + ago(t.createdAt);
    var mr = el('div', 'sp-meta', meta);
    if (t.session && /^https:\/\/claude\.ai\//.test(t.session)) { var a = el('a', 'sp-link', 'Open chat'); a.href = t.session; a.target = '_blank'; a.rel = 'noopener'; mr.appendChild(document.createTextNode(' \u00b7 ')); mr.appendChild(a); }
    c.appendChild(mr);
    if (t.sendError) {
      var er = el('div', 'sp-err', t.sendError + ' ');
      var rt = el('button', 'sp-retry', 'Retry'); rt.type = 'button';
      rt.addEventListener('click', function () { rt.disabled = true; er.firstChild.textContent = 'Sending… '; send({ id: t.id, send: true }); });
      er.appendChild(rt); c.appendChild(er);
    }
    if (t.note) c.appendChild(el('div', 'sp-note', t.note));
    return c;
  }

  function draw() {
    listEl.textContent = '';
    var open = tasks.filter(function (t) { return t.status !== 'done'; }), done = tasks.filter(function (t) { return t.status === 'done'; });
    if (!tasks.length) listEl.appendChild(el('div', 'ag-empty', 'Nothing waiting. Add something above.'));
    open.forEach(function (t) { listEl.appendChild(row(t)); });
    if (done.length) {
      var d = el('details', 'sp-done'); var s = el('summary', '', 'Done (' + done.length + ')'); d.appendChild(s);
      if (draw.openDone) d.open = true;
      d.addEventListener('toggle', function () { draw.openDone = d.open; });
      done.forEach(function (t) { d.appendChild(row(t)); });
      var clr = el('button', 'sp-btn', 'Clear done'); clr.type = 'button';
      clr.addEventListener('click', function () { api('/api/tasks?done=1', { method: 'DELETE' }).then(load); });
      d.appendChild(clr); listEl.appendChild(d);
    }
  }

  function load() {
    return api('/api/tasks').then(function (r) {
      if (r.status === 200 && Array.isArray(r.data.tasks)) { tasks = r.data.tasks; connected = !!r.data.connected; setHint(); draw(); }
      else if (r.status && r.status !== 401) note(r.data.error || 'Could not load tasks', true);
    });
  }
  function send(body) {
    return api('/api/tasks', { method: 'POST', body: body }).then(function (r) {
      if (r.status === 200) { note(''); return load(); }
      note(r.data.error || 'Could not save', true);
    });
  }
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var v = input.value.trim(); if (!v) return;
    addBtn.disabled = true; if (connected) note('Sending to Claude…');
    send({ text: v }).then(function () { addBtn.disabled = false; if (!msgEl.classList.contains('bad')) input.value = ''; });
  });

  /* ---------- refresh while visible; Claude's updates arrive via the live feed (dashPull) ---------- */
  function loadInfo() { api('/api/settings').then(function (r) { if (r.status === 200) { if (r.data.tz) tz = r.data.tz; showBackup(r.data.backups); draw(); } }); }
  function start() { load(); loadInfo(); clearInterval(timer); timer = setInterval(function () { if (!document.hidden && active()) load(); }, 15000); }
  window.dashSysRefresh = function () { if (active()) load(); };
  document.querySelectorAll('.tab[data-view="system"]').forEach(function (t) { t.addEventListener('click', start); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden && active()) load(); });
})();
