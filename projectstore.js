'use strict';
/* Projects: folders, each holding entries (name, status, money, notes). One small JSON file, replaced as a whole on save. */
const fs = require('fs');

const STATUSES = ['Watching', 'Bought', 'Repairing', 'Listed', 'Sold'];
const MAX_FOLDERS = 50, MAX_ITEMS = 500;

const str = (v, n) => String(v == null ? '' : v).slice(0, n);
const money = (v) => { if (v === '' || v == null) return null; const n = Number(v); return isFinite(n) && n >= 0 && n < 1e9 ? Math.round(n * 100) / 100 : null; };

function clean(doc) {
  const out = { folders: [] };
  const fs_ = doc && Array.isArray(doc.folders) ? doc.folders.slice(0, MAX_FOLDERS) : [];
  fs_.forEach((f) => {
    if (!f || typeof f !== 'object') return;
    const items = (Array.isArray(f.items) ? f.items : []).slice(0, MAX_ITEMS).map((it) => ({
      id: str(it && it.id, 40) || Math.random().toString(36).slice(2, 10),
      name: str(it && it.name, 80),
      status: STATUSES.includes(it && it.status) ? it.status : 'Watching',
      paid: money(it && it.paid), repairs: money(it && it.repairs), sell: money(it && it.sell),
      notes: str(it && it.notes, 1000),
      updated: Number(it && it.updated) || Date.now(),
    })).filter((it) => it.name);
    out.folders.push({ id: str(f.id, 40) || Math.random().toString(36).slice(2, 10), name: str(f.name, 60) || 'Folder', items });
  });
  return out;
}

class ProjectStore {
  constructor(opts) { this.file = opts.file; this.doc = { folders: [] }; this.reload(); }
  reload() {
    try { this.doc = clean(JSON.parse(fs.readFileSync(this.file, 'utf8'))); } catch (e) { this.doc = { folders: [] }; }
  }
  get() { return this.doc; }
  set(doc) {
    this.doc = clean(doc);
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.doc));
    fs.renameSync(tmp, this.file);
    return this.doc;
  }
}

module.exports = { ProjectStore, clean, STATUSES };
