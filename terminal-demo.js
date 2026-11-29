'use strict';
/* Terminal demo: types a question, then streams back code or a short answer.
   Vanilla take on Aceternity's "terminal-demo" (no React / Tailwind needed).
   Mounts into #termDemo. Tap the terminal to replay. */
(function () {
  var mount = document.getElementById('termDemo');
  if (!mount) return;

  /* What the demo "chats" about. lang = syntax highlighting; no lang = plain short answer. */
  var TURNS = [
    { q: 'debounce function in js', lang: 'js', a: [
      'function debounce(fn, ms = 300) {',
      '  let t;',
      '  return (...args) => {',
      '    clearTimeout(t);',
      '    t = setTimeout(() => fn(...args), ms);',
      '  };',
      '}'
    ].join('\n') },
    { q: 'capital of Baja California?', a: 'Mexicali.' },
    { q: 'express route for the current time', lang: 'js', a: [
      "app.get('/api/time', (req, res) => {",
      "  const now = new Date().toLocaleString('en-US', {",
      "    timeZone: 'America/Tijuana',",
      '  });',
      '  res.json({ now });',
      '});'
    ].join('\n') },
    { q: 'is 2026 a leap year?', a: 'No. Next one is 2028.' },
    { q: 'what is using port 3000', lang: 'sh', a: 'lsof -i :3000' }
  ];

  var KEYWORDS = /^(function|return|const|let|var|new|await|async|if|else|for|while|of|in|true|false|null)$/;

  /* Split source into [class, text] pieces: k keyword, s string, n number, f function/command, c comment. */
  function tokenize(src, lang) {
    if (!lang) return [['', src]];
    var re = lang === 'sh'
      ? /(#.*)|("[^"\n]*"|'[^'\n]*')|(-{1,2}[A-Za-z][\w-]*)|([\w.\/:@-]+)|(\n)|([\s\S])/g
      : /(\/\/.*)|("[^"\n]*"|'[^'\n]*'|`[^`\n]*`)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_$][\w$]*)|([\s\S])/g;
    var out = [], m, first = true;
    function push(cls, text) {
      var last = out[out.length - 1];
      if (last && last[0] === cls) last[1] += text; else out.push([cls, text]);
    }
    while ((m = re.exec(src))) {
      if (lang === 'sh') {
        if (m[1]) push('c', m[1]);
        else if (m[2]) { push('s', m[2]); first = false; }
        else if (m[3]) { push('k', m[3]); first = false; }
        else if (m[4]) { push(first ? 'f' : '', m[4]); first = false; }
        else if (m[5]) { push('', m[5]); first = true; }
        else push('', m[6]);
      } else {
        if (m[1]) push('c', m[1]);
        else if (m[2]) push('s', m[2]);
        else if (m[3]) push('n', m[3]);
        else if (m[4]) push(KEYWORDS.test(m[4]) ? 'k' : (src.charAt(re.lastIndex) === '(' ? 'f' : ''), m[4]);
        else push('', m[5]);
      }
    }
    return out;
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var body, cur = el('span', 't-cur');
  var runId = 0, active = false, waiters = [];

  function flush() { var w = waiters; waiters = []; w.forEach(function (r) { r(); }); }
  function setActive(v) { active = v; if (v) flush(); }

  /* Sleep, then hold while the terminal is off-screen. Resolves false if this run was replaced. */
  async function wait(id, ms) {
    await sleep(ms);
    while (!active && id === runId) await new Promise(function (r) { waiters.push(r); });
    return id === runId;
  }

  function build() {
    mount.textContent = '';
    var term = el('div', 'term');
    term.setAttribute('role', 'img');
    term.setAttribute('aria-label', 'Animated terminal demo: questions typed in, answered with code or a short reply. Tap to replay.');
    var bar = el('div', 'term-bar');
    bar.appendChild(el('i')); bar.appendChild(el('i')); bar.appendChild(el('i'));
    bar.appendChild(el('b', '', 'ask'));
    body = el('div', 'term-body');
    term.appendChild(bar);
    term.appendChild(body);
    mount.appendChild(term);
  }

  function addTurn(t) {
    var turn = el('div', 't-turn');
    var q = el('div', 't-q');
    q.appendChild(el('span', 't-p', '❯'));
    var qt = el('span', 't-txt');
    q.appendChild(qt);
    var a = el('div', 't-a' + (t.lang ? ' code' : ''));
    turn.appendChild(q);
    turn.appendChild(a);
    body.appendChild(turn);
    return { q: q, qt: qt, a: a };
  }

  function toBottom() { body.scrollTop = body.scrollHeight; }

  /* Type the question, pause, then stream the answer. Resolves false if cancelled. */
  async function play(id, t) {
    var row = addTurn(t);
    var node = document.createTextNode('');
    row.qt.appendChild(node);
    row.q.appendChild(cur);
    toBottom();
    if (!(await wait(id, 500))) return false;
    for (var ch of t.q) {
      node.data += ch;
      if (!(await wait(id, ch === ' ' ? 22 : 30 + Math.random() * 45))) return false;
    }
    if (!(await wait(id, 420))) return false;
    row.a.appendChild(cur);
    var toks = tokenize(t.a, t.lang);
    var per = t.lang ? 9 : 26;
    for (var i = 0; i < toks.length; i++) {
      var span = el('span', toks[i][0]);
      var tn = document.createTextNode('');
      span.appendChild(tn);
      row.a.insertBefore(span, cur);
      for (var c of toks[i][1]) {
        tn.data += c;
        toBottom();
        if (!(await wait(id, c === '\n' ? 70 : per))) return false;
      }
    }
    return true;
  }

  async function run(id) {
    for (;;) {
      for (var i = 0; i < TURNS.length; i++) {
        if (!(await play(id, TURNS[i]))) return;
        if (!(await wait(id, 1000))) return;
      }
      var end = el('div', 't-q');
      end.appendChild(el('span', 't-p', '❯'));
      end.appendChild(cur);
      body.appendChild(end);
      toBottom();
      if (!(await wait(id, 2600))) return;
      body.classList.add('fade');
      if (!(await wait(id, 350))) return;
      body.textContent = '';
      body.scrollTop = 0;
      body.classList.remove('fade');
      if (!(await wait(id, 250))) return;
    }
  }

  function restart() {
    runId++;
    flush();
    body.textContent = '';
    body.scrollTop = 0;
    body.classList.remove('fade');
    run(runId);
  }

  /* Reduced motion: show the whole conversation at once, no animation, no replay. */
  function renderStatic() {
    TURNS.forEach(function (t) {
      var row = addTurn(t);
      row.qt.textContent = t.q;
      tokenize(t.a, t.lang).forEach(function (p) {
        var span = el('span', p[0]);
        span.textContent = p[1];
        row.a.appendChild(span);
      });
    });
  }

  build();
  if (reduced) { renderStatic(); return; }

  var inView = 'IntersectionObserver' in window ? false : true;
  function sync() { setActive(inView && !document.hidden); }
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function (entries) {
      inView = entries[entries.length - 1].isIntersecting;
      sync();
    }, { threshold: 0.2 }).observe(mount);
  }
  document.addEventListener('visibilitychange', sync);
  mount.addEventListener('click', restart);
  sync();
  restart();
})();
