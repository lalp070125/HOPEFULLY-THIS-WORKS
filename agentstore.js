'use strict';
/* Agents: what each Claude agent or session says it is working on. Agents report in (connector tool or POST /api/agents);
   the app shows them. One record per agent name, kept 48 hours, in memory plus a small file so a restart does not lose them. */
const fs = require('fs');

const STATUSES = ['working', 'waiting', 'done'];
const KEEP_MS = 48 * 3600 * 1000;
const MAX = 30;
const clip = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);

class AgentStore {
  constructor(opts) { this.file = opts.file; this.items = []; this.reload(); }

  reload() {
    try { const j = JSON.parse(fs.readFileSync(this.file, 'utf8')); this.items = Array.isArray(j) ? j.slice(-MAX) : []; } catch (e) { this.items = []; }
  }

  _save() {
    try { fs.writeFileSync(this.file, JSON.stringify(this.items)); } catch (e) { console.error('Agents save failed:', e.message); }
  }

  _prune() {
    const cut = Date.now() - KEEP_MS;
    this.items = this.items.filter((a) => a.updatedAt >= cut).slice(-MAX);
  }

  report(b) {
    const name = clip(b && b.name, 60);
    if (!name) { const e = new Error('name is required'); e.code = 'BAD_REQUEST'; throw e; }
    const status = STATUSES.includes(b.status) ? b.status : 'working';
    const key = name.toLowerCase();
    const prev = this.items.find((a) => a.name.toLowerCase() === key);
    const rec = {
      name, status,
      task: clip(b.task, 160) || (prev && prev.task) || '',
      note: clip(b.note, 240),
      startedAt: prev && prev.status !== 'done' ? prev.startedAt : Date.now(),
      updatedAt: Date.now(),
    };
    this.items = this.items.filter((a) => a.name.toLowerCase() !== key);
    this.items.push(rec);
    this._prune(); this._save();
    return rec;
  }

  remove(name) {
    const key = clip(name, 60).toLowerCase();
    const n = this.items.length;
    this.items = this.items.filter((a) => a.name.toLowerCase() !== key);
    if (this.items.length !== n) this._save();
    return this.items.length !== n;
  }

  list() { this._prune(); return this.items.slice().sort((a, b) => b.updatedAt - a.updatedAt); }
}

module.exports = { AgentStore };
