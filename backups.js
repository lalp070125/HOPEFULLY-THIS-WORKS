'use strict';
/*
 * Backups of the dashboard's own data (schedules, Claude log and usage, health, metrics, Railway estimate).
 * Not included on purpose: the Hubspace session file (it holds login tokens).
 * - One snapshot a day on the Railway volume, newest 7 kept.
 * - bundle() builds a download of the live data; restore() puts a bundle back.
 */
const fs = require('fs');
const path = require('path');

const FILES = ['schedules.json', 'routines.json', 'claude-log.json', 'claude-usage.json', 'health.json', 'cars.json', 'tasks.json', 'metrics.json', 'railway.json', 'history.json', 'fx.json', 'shift.json', 'shift-history.json', 'shift-requests.json', 'shift-opens.json', 'shift-lab.json', 'shift-lab-history.json', 'shift-lab-requests.json', 'shift-lab-opens.json'];
const RESTORABLE = ['schedules.json', 'routines.json', 'claude-log.json', 'claude-usage.json', 'health.json', 'cars.json', 'tasks.json', 'history.json', 'fx.json', 'shift.json', 'shift-history.json', 'shift-requests.json', 'shift-opens.json', 'shift-lab.json', 'shift-lab-history.json', 'shift-lab-requests.json', 'shift-lab-opens.json']; // the rest rebuild themselves
const KEEP_DAILY = 7;
const KEEP_PRE = 3;
const MAX_BYTES = 2 * 1024 * 1024;

class Backups {
  /* reload: { 'health.json': () => store.reload(), ... } called after a restore */
  constructor(opts) {
    this.dataDir = opts.dataDir;
    this.dir = path.join(opts.dataDir, 'backups');
    this.tz = opts.tz || 'America/Tijuana';
    this.reload = opts.reload || {};
    this.lastError = null;
  }

  today() { return new Intl.DateTimeFormat('en-CA', { timeZone: this.tz }).format(new Date()); }

  readLive() {
    const files = {};
    for (const name of FILES) {
      try { files[name] = JSON.parse(fs.readFileSync(path.join(this.dataDir, name), 'utf8')); } catch (e) { /* not created yet */ }
    }
    return files;
  }

  bundle() { return { app: 'dashboard-backup', version: 1, createdAt: Date.now(), files: this.readLive() }; }

  _write(file, obj) {
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(path.join(this.dir, file), JSON.stringify(obj), { mode: 0o600 });
  }

  _prune() {
    const all = fs.readdirSync(this.dir);
    const trim = (re, keep) => all.filter((f) => re.test(f)).sort().reverse().slice(keep).forEach((f) => { try { fs.unlinkSync(path.join(this.dir, f)); } catch (e) { /* ignore */ } });
    trim(/^\d{4}-\d{2}-\d{2}\.json$/, KEEP_DAILY);
    trim(/^pre-restore-\d+\.json$/, KEEP_PRE);
  }

  /* Back up now. Overwrites today's snapshot, so "Back up now" always captures the latest. */
  snapshot() {
    try {
      const b = this.bundle();
      this._write(this.today() + '.json', b);
      this._prune();
      this.lastError = null;
      return { date: this.today(), at: b.createdAt };
    } catch (e) {
      this.lastError = e.message;
      console.error('Backup failed:', e.message);
      return null;
    }
  }

  list() {
    try {
      return fs.readdirSync(this.dir).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().reverse().map((f) => {
        const st = fs.statSync(path.join(this.dir, f));
        return { date: f.slice(0, 10), at: st.mtimeMs, bytes: st.size };
      });
    } catch (e) { return []; }
  }

  status() {
    const items = this.list();
    return { last: items[0] || null, count: items.length, keep: KEEP_DAILY, error: this.lastError };
  }

  /* Make sure today has a snapshot; checked hourly, so it also catches up after a restart. */
  start() {
    const tick = () => { if (!this.list().some((x) => x.date === this.today())) this.snapshot(); };
    setTimeout(tick, 5000).unref();
    const t = setInterval(tick, 60 * 60 * 1000);
    t.unref();
  }

  restore(b) {
    if (!b || typeof b !== 'object' || b.app !== 'dashboard-backup' || !b.files || typeof b.files !== 'object') {
      const e = new Error('That is not a dashboard backup file.'); e.code = 'BAD_REQUEST'; throw e;
    }
    if (JSON.stringify(b).length > MAX_BYTES) { const e = new Error('Backup file is too large.'); e.code = 'BAD_REQUEST'; throw e; }
    const names = Object.keys(b.files).filter((n) => RESTORABLE.includes(n));
    if (!names.length) { const e = new Error('Nothing in that backup can be restored.'); e.code = 'BAD_REQUEST'; throw e; }
    for (const n of names) {
      const v = b.files[n];
      if (v === null || typeof v !== 'object') { const e = new Error('Backup file is damaged (' + n + ').'); e.code = 'BAD_REQUEST'; throw e; }
    }
    // Safety copy of what is there now, so a restore can be undone
    try { this._write('pre-restore-' + Date.now() + '.json', this.bundle()); this._prune(); } catch (e) { /* best effort */ }
    for (const n of names) {
      fs.mkdirSync(this.dataDir, { recursive: true });
      fs.writeFileSync(path.join(this.dataDir, n), JSON.stringify(b.files[n]), { mode: 0o600 });
      if (this.reload[n]) this.reload[n]();
    }
    return names;
  }
}

module.exports = { Backups, FILES, RESTORABLE };
