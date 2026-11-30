'use strict';
/* Tasks for Claude: things the user leaves from the phone (System page) for Claude to do in a chat.
   Claude reads them with the list_tasks connector tool and marks them with update_task. Done tasks are kept 7 days. */
const fs = require('fs');

const STATUS = ['open', 'working', 'done'];
const MAX = 100;
const KEEP_DONE_MS = 7 * 24 * 3600 * 1000;
const clip = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
const bad = (m) => Object.assign(new Error(m), { code: 'BAD_REQUEST' });

class TaskStore {
  constructor(opts) {
    this.file = opts.file;
    this.tasks = [];
    this.reload();
  }

  reload() {
    try {
      const j = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.tasks = Array.isArray(j.tasks) ? j.tasks.slice(0, MAX) : [];
    } catch (e) { this.tasks = []; }
    this._prune();
  }

  _save() {
    try { fs.writeFileSync(this.file, JSON.stringify({ tasks: this.tasks })); } catch (e) { console.error('Tasks save failed:', e.message); }
  }

  _prune() {
    const cut = Date.now() - KEEP_DONE_MS;
    this.tasks = this.tasks.filter((t) => t.status !== 'done' || (t.doneAt || t.updatedAt || 0) > cut);
  }

  add(text, from) {
    text = clip(text, 400);
    if (!text) throw bad('Write what you want Claude to do.');
    this._prune();
    if (this.tasks.length >= MAX) throw bad('Too many tasks. Clear some done ones first.');
    const now = Date.now();
    const t = { id: Math.random().toString(16).slice(2, 10), text, status: 'open', note: '', from: from === 'claude' ? 'claude' : 'phone', session: '', sendError: '', createdAt: now, updatedAt: now, doneAt: null };
    this.tasks.push(t);
    this._save();
    return t;
  }

  /* By id, or by words from the text when exactly one task matches (open ones first). */
  find(ref) {
    ref = clip(ref, 120).toLowerCase();
    if (!ref) return null;
    const byId = this.tasks.find((t) => t.id === ref);
    if (byId) return byId;
    const hit = (list) => list.filter((t) => t.text.toLowerCase().includes(ref));
    const open = hit(this.tasks.filter((t) => t.status !== 'done'));
    if (open.length === 1) return open[0];
    if (open.length > 1) return null;
    const all = hit(this.tasks);
    return all.length === 1 ? all[0] : null;
  }

  update(ref, b) {
    const t = this.find(ref);
    if (!t) throw bad('No single task matches "' + clip(ref, 60) + '". Use the id from list_tasks.');
    b = b || {};
    if (b.status != null && !STATUS.includes(b.status)) throw bad('status must be one of: ' + STATUS.join(', '));
    const now = Date.now();
    if (b.status && b.status !== t.status) { t.status = b.status; t.doneAt = b.status === 'done' ? now : null; }
    if (b.note != null) t.note = clip(b.note, 300);
    t.updatedAt = now;
    this._save();
    return t;
  }

  /* Result of sending a task to Claude: a session link on success, or an error to show with a Retry button. */
  setSent(id, r) {
    const t = this.tasks.find((x) => x.id === id);
    if (!t) return null;
    r = r || {};
    t.session = clip(r.url || '', 200);
    t.sendError = clip(r.error || '', 200);
    if (!r.error && t.status === 'open') t.status = 'working';
    t.updatedAt = Date.now();
    this._save();
    return t;
  }

  get(id) { return this.tasks.find((t) => t.id === id) || null; }

  remove(id) {
    const n = this.tasks.length;
    this.tasks = this.tasks.filter((t) => t.id !== id);
    if (this.tasks.length !== n) this._save();
    return this.tasks.length !== n;
  }

  clearDone() {
    const n = this.tasks.length;
    this.tasks = this.tasks.filter((t) => t.status !== 'done');
    if (this.tasks.length !== n) this._save();
    return n - this.tasks.length;
  }

  list() {
    this._prune();
    const rank = { working: 0, open: 1, done: 2 };
    return this.tasks.slice().sort((a, b) => rank[a.status] - rank[b.status] || (a.status === 'done' ? b.updatedAt - a.updatedAt : a.createdAt - b.createdAt));
  }

  openCount() { return this.tasks.filter((t) => t.status !== 'done').length; }
}

module.exports = { TaskStore };
