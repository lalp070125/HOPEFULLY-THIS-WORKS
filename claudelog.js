'use strict';
/* Claude Log: conversations sent here by the Shortcut or by Claude's connector. Saved on the volume, newest last. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAX_ENTRIES = 200;
const clip = (v, n) => String(v == null ? '' : v).slice(0, n);

class ClaudeLog {
  constructor(opts) {
    this.file = opts.file;
    this.items = [];
    try {
      const j = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (Array.isArray(j)) this.items = j.slice(-MAX_ENTRIES);
    } catch (e) { /* first run */ }
  }

  reload() {
    try { const j = JSON.parse(fs.readFileSync(this.file, 'utf8')); this.items = Array.isArray(j) ? j.slice(-MAX_ENTRIES) : []; } catch (e) { this.items = []; }
  }

  _save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.items));
    } catch (e) { console.error('Claude log save failed:', e.message); }
  }

  /* kind: 'chat' (a question and answer, or a summary) or 'start' (a session was opened) */
  add(e) {
    const item = {
      id: crypto.randomBytes(6).toString('hex'),
      at: Date.now(),
      kind: e.kind === 'start' ? 'start' : 'chat',
      source: e.source === 'connector' ? 'connector' : 'shortcut',
      title: clip(e.title, 120),
      question: clip(e.question, 4000),
      answer: clip(e.answer, 8000),
      summary: clip(e.summary, 4000),
    };
    if (item.kind === 'chat' && !item.title) item.title = clip(item.question || item.summary || item.answer, 60) || 'Conversation';
    if (item.kind === 'start' && !item.title) item.title = 'Session started';
    this.items.push(item);
    if (this.items.length > MAX_ENTRIES) this.items = this.items.slice(-MAX_ENTRIES);
    this._save();
    return item;
  }

  list(limit) { return this.items.slice(-(limit || 50)).reverse(); }

  remove(id) {
    const n = this.items.length;
    this.items = this.items.filter((x) => x.id !== id);
    if (this.items.length !== n) this._save();
    return this.items.length !== n;
  }

  count() { return this.items.length; }
}

module.exports = { ClaudeLog };
