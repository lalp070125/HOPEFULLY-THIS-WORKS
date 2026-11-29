'use strict';
/* Terminal on Home: type a question, the answer streams back from /api/ask.
   Short answers show as plain text; code arrives in fenced blocks and is highlighted as it streams.
   Type "clear" to start over. */
(function () {
  var mount = document.getElementById('terminal');
  if (!mount) return;

  var KEYWORDS = /^(function|return|const|let|var|new|await|async|if|else|for|while|of|in|true|false|null|import|from|export|class|def|None|True|False)$/;
  var LANGS = { js: 'js', javascript: 'js', jsx: 'js', ts: 'js', typescript: 'js', json: 'js', node: 'js', py: 'js', python: 'js',
                sh: 'sh', bash: 'sh', shell: 'sh', zsh: 'sh', console: 'sh' };

  /* Split one line into [class, text] pieces: k keyword, s string, n number, f function/command, c comment. */
  function tokenize(src, lang) {
    if (!lang) return [['', src]];
    var re = lang === 'sh'
      ? /(#.*)|("[^"\n]*"|'[^'\n]*')|(-{1,2}[A-Za-z][\w-]*)|([\w.\/:@-]+)|(\n)|([\s\S])/g
      : /(\/\/.*|#.*)|("[^"\n]*"|'[^'\n]*'|`[^`\n]*`)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_$][\w$]*)|([\s\S])/g;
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

  var history = [];            // what the AI remembers: {role, content}
  var cur = el('span', 't-cur');
  var term, body, form, input, busy = false;

  function toBottom() { body.scrollTop = body.scrollHeight; }
  function nearBottom() { return body.scrollHeight - body.scrollTop - body.clientHeight < 48; }

  /* Turns streamed text into lines, plain or highlighted code, and keeps a blinking cursor at the end. */
  function Renderer(root) {
    var buf = '', raw = '', inCode = false, lang = null;
    var seg = null, hasContent = false, blanks = 0;
    var pend = el('span', 't-pend');
    root.textContent = '';
    root.appendChild(pend);
    root.appendChild(cur);

    function lead() { return hasContent ? new Array(blanks + 2).join('\n') : ''; }
    function newSeg(code) {
      seg = el('div', 't-seg' + (code ? ' code' : ''));
      root.appendChild(seg);
      seg.appendChild(pend);
      seg.appendChild(cur);
      hasContent = false;
      blanks = 0;
    }
    function write(line) {
      var toks = tokenize(line, inCode ? lang : null);
      toks[0] = [toks[0][0], lead() + toks[0][1]];
      toks.forEach(function (t) {
        var s = el('span', t[0]);
        s.textContent = t[1];
        seg.insertBefore(s, pend);
      });
      hasContent = true;
      blanks = 0;
    }
    function processLine(line) {
      pend.textContent = '';
      var m = /^\s*```\s*([\w+-]*)\s*$/.exec(line);
      if (m) {
        if (!inCode) { inCode = true; lang = LANGS[m[1].toLowerCase()] || null; newSeg(true); }
        else { inCode = false; lang = null; seg = null; }
        return;
      }
      if (!line.trim()) { if (seg && hasContent) blanks++; return; }
      if (!seg) newSeg(inCode);
      write(line);
    }
    function showPending() {
      if (!buf || /^\s*`/.test(buf)) { pend.textContent = ''; return; }
      if (!seg) newSeg(inCode);
      pend.textContent = lead() + buf;
    }

    this.push = function (s) {
      var stick = nearBottom();
      raw += s;
      buf += s;
      var i;
      while ((i = buf.indexOf('\n')) >= 0) {
        processLine(buf.slice(0, i).replace(/\r$/, ''));
        buf = buf.slice(i + 1);
      }
      showPending();
      if (stick) toBottom();
    };
    this.finish = function () {
      if (buf.length) { processLine(buf.replace(/\r$/, '')); buf = ''; }
      pend.textContent = '';
      if (cur.parentNode) cur.parentNode.removeChild(cur);
    };
    this.text = function () { return raw; };
  }

  function build() {
    mount.textContent = '';
    term = el('div', 'term');
    var bar = el('div', 'term-bar');
    bar.appendChild(el('i')); bar.appendChild(el('i')); bar.appendChild(el('i'));
    bar.appendChild(el('b', '', 'ask'));
    body = el('div', 'term-body');
    body.appendChild(el('div', 't-hint', 'Ask a question or ask for code. Type clear to start over.'));
    form = el('form', 't-form');
    form.setAttribute('autocomplete', 'off');
    form.appendChild(el('span', 't-p', '❯'));
    input = el('input', 't-in');
    input.type = 'text';
    input.placeholder = 'ask anything';
    input.setAttribute('enterkeyhint', 'send');
    input.setAttribute('autocapitalize', 'off');
    input.setAttribute('autocorrect', 'off');
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('spellcheck', 'false');
    input.setAttribute('aria-label', 'Ask a question');
    form.appendChild(input);
    body.appendChild(form);
    term.appendChild(bar);
    term.appendChild(body);
    mount.appendChild(term);

    form.addEventListener('submit', onSubmit);
    term.addEventListener('click', function () {
      var sel = window.getSelection && window.getSelection();
      if (!sel || !String(sel)) input.focus(); // tapping the terminal opens the keyboard, unless you are selecting text to copy
    });
    input.addEventListener('focus', function () {
      setTimeout(function () { if (term.scrollIntoView) term.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 350);
    });
  }

  function addTurn(text) {
    var turn = el('div', 't-turn');
    var q = el('div', 't-q');
    q.appendChild(el('span', 't-p', '❯'));
    q.appendChild(el('span', 't-txt', text));
    var a = el('div', 't-a');
    turn.appendChild(q);
    turn.appendChild(a);
    body.insertBefore(turn, form);
    toBottom();
    return a;
  }

  function showError(a, msg) {
    var e = el('div', 't-err', msg);
    a.textContent = '';
    a.appendChild(e);
    toBottom();
  }

  function clearAll() {
    var turns = body.querySelectorAll('.t-turn');
    for (var i = 0; i < turns.length; i++) turns[i].parentNode.removeChild(turns[i]);
    history = [];
    input.value = '';
    body.scrollTop = 0;
  }

  /* Sends the conversation, feeds the streamed reply to the renderer. Returns an error message or ''. */
  async function ask(pin, rend) {
    var n = Math.min(history.length, 11); // keeps the last few turns; always starts with a question
    var res;
    try {
      res = await fetch('/api/ask', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-pin': pin },
        body: JSON.stringify({ messages: history.slice(history.length - n) })
      });
    } catch (e) { return 'No connection. Check your internet and try again.'; }
    if (!res.ok) {
      var j = {};
      try { j = await res.json(); } catch (e) {}
      if (res.status === 401) return 'Wrong PIN or the session ended. Enter your PIN on the Lights tab.';
      return j.error || 'Something went wrong. Try again.';
    }
    try {
      if (res.body && res.body.getReader) {
        var reader = res.body.getReader(), dec = new TextDecoder('utf-8');
        for (;;) {
          var r = await reader.read();
          if (r.done) break;
          rend.push(dec.decode(r.value, { stream: true }));
        }
        var tail = dec.decode();
        if (tail) rend.push(tail);
      } else {
        rend.push(await res.text());
      }
    } catch (e) { if (!rend.text()) return 'The connection dropped. Try again.'; }
    return '';
  }

  async function onSubmit(e) {
    e.preventDefault();
    if (busy) return;
    var text = input.value.trim();
    if (!text) return;
    if (text.toLowerCase() === 'clear') { clearAll(); return; }
    input.value = '';
    var a = addTurn(text);
    var pin = window.dashPin ? window.dashPin() : '';
    if (!pin) { showError(a, 'Enter your PIN on the Lights tab first.'); return; }

    busy = true;
    form.classList.add('busy');
    input.readOnly = true;
    history.push({ role: 'user', content: text });
    var rend = new Renderer(a);
    var err = '';
    try { err = await ask(pin, rend); } catch (x) { err = 'Something went wrong. Try again.'; }
    rend.finish();
    var answer = rend.text().trim();
    if (err) { history.pop(); if (!answer) showError(a, err); else a.appendChild(el('div', 't-err', err)); }
    else if (!answer) { history.pop(); showError(a, 'No answer came back. Try again.'); }
    else history.push({ role: 'assistant', content: answer });
    busy = false;
    form.classList.remove('busy');
    input.readOnly = false;
    input.focus();
    toBottom();
  }

  build();
})();
