'use strict';
/*
 * Shift Board data: one JSON document in shift.json next to the other data files (never in git: it holds
 * coworkers' names and scores). The page does the planning; the server keeps the document, checks its shape
 * and size, and gives each save a version number so two phones cannot silently overwrite each other.
 * Changes made on Luis's Developer page first save a copy of the team, settings and rules in
 * shift-history.json (the last KEEP copies), so they can be undone.
 */
const fs = require('fs');
const path = require('path');

const MAX_BYTES = 2 * 1024 * 1024;
const KEEP = 15; // saved copies for undo

function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, text, { mode: 0o600 });
  fs.renameSync(tmp, file);
}
const copy = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));

class ShiftStore {
  constructor(opts) {
    this.file = opts.file;
    this.histFile = opts.histFile || path.join(path.dirname(opts.file), 'shift-history.json');
    this.reload();
  }

  reload() {
    let d = null;
    try { d = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (e) {}
    this.doc = d && d.doc && typeof d.doc === 'object' ? d.doc : null;
    this.version = d && Number.isInteger(d.version) ? d.version : 0;
    this.savedAt = d && d.savedAt || null;
    let h = null;
    try { h = JSON.parse(fs.readFileSync(this.histFile, 'utf8')); } catch (e) {}
    this.hist = h && Array.isArray(h.items) ? h.items.filter((x) => x && x.id && x.part) : [];
  }

  /* the saved copies, newest first, without their contents */
  history() {
    return this.hist.slice().reverse().map((x) => ({ id: x.id, at: x.at, label: x.label, people: (x.part.people || []).length }));
  }
  saveHist() {
    try { writeAtomic(this.histFile, JSON.stringify({ items: this.hist })); return true; }
    catch (e) { console.error('Could not save Shift Board history:', e.message); return false; }
  }

  /* a Developer page change: keep a copy of the team, settings and rules as they are now, then save */
  devPut(doc, base, label) {
    const bad = check(doc);
    if (bad) return { status: 400, error: bad };
    if (base !== this.version) return { status: 409, error: 'Changed on another phone', current: this.get() };
    const before = this.hist.slice();
    if (this.doc) {
      const d = this.doc;
      this.hist.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), at: new Date().toISOString(),
        label: String(label || 'Developer change').slice(0, 140), part: copy({ people: d.people || [], settings: d.settings || {}, config: d.config || null }) });
      while (this.hist.length > KEEP) this.hist.shift();
      if (!this.saveHist()) { this.hist = before; return { status: 500, error: 'Could not save a copy first, so nothing changed' }; }
    }
    const r = this.put(doc, base);
    if (!r.ok && this.doc) { this.hist = before; this.saveHist(); } // the save failed: drop the copy again
    return r;
  }

  /* undo the newest Developer page change: the team, settings and rules go back; boards and plans stay */
  undo(base) {
    if (base !== this.version) return { status: 409, error: 'Changed on another phone', current: this.get() };
    const last = this.hist[this.hist.length - 1];
    if (!last || !this.doc) return { status: 400, error: 'Nothing to undo' };
    const doc = Object.assign({}, this.doc, copy({ people: last.part.people, settings: last.part.settings }));
    if (last.part.config) doc.config = copy(last.part.config); else delete doc.config;
    const r = this.put(doc, base);
    if (!r.ok) return r;
    this.hist.pop(); this.saveHist();
    return Object.assign(r, { label: last.label });
  }

  get() { return { doc: this.doc, version: this.version, savedAt: this.savedAt }; }

  /* Returns { ok, version } or { error, status } */
  put(doc, base) {
    const bad = check(doc);
    if (bad) return { status: 400, error: bad };
    if (base !== this.version) return { status: 409, error: 'Changed on another phone', current: this.get() };
    const text = JSON.stringify({ doc, version: this.version + 1, savedAt: new Date().toISOString() });
    if (text.length > MAX_BYTES) return { status: 413, error: 'Too much data' };
    try {
      writeAtomic(this.file, text);
    } catch (e) {
      console.error('Could not save Shift Board:', e.message);
      return { status: 500, error: 'Could not save' };
    }
    this.doc = doc; this.version += 1; this.savedAt = new Date().toISOString();
    return { ok: true, version: this.version, savedAt: this.savedAt };
  }
}

/* A light check of the document's shape: enough to keep junk out, loose enough for new fields later */
function check(doc) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return 'Send a document';
  if (!Array.isArray(doc.people) || doc.people.length > 300) return 'people must be a list';
  for (const p of doc.people) {
    if (!p || typeof p !== 'object' || typeof p.id !== 'string' || p.id.length > 40 || typeof p.name !== 'string' || p.name.length > 60) return 'Each person needs an id and a name';
  }
  if (!doc.plans || typeof doc.plans !== 'object' || Array.isArray(doc.plans)) return 'plans must be an object';
  for (const k of Object.keys(doc.plans)) if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) return 'Plans are keyed by date';
  if (doc.settings != null && (typeof doc.settings !== 'object' || Array.isArray(doc.settings))) return 'settings must be an object';
  if (doc.config != null) { // the rules from the Developer page: spots, spot types, lunch rules, score weights
    const c = doc.config;
    if (typeof c !== 'object' || Array.isArray(c)) return 'config must be an object';
    if (c.spots != null && (!Array.isArray(c.spots) || c.spots.length > 40)) return 'config.spots must be a list of up to 40';
    if (c.skills != null && (!Array.isArray(c.skills) || c.skills.length > 30)) return 'config.skills must be a list of up to 30';
    for (const x of (c.spots || []).concat(c.skills || [])) if (!x || typeof x !== 'object' || JSON.stringify(x).length > 400) return 'Each spot needs a short description';
  }
  return null;
}

module.exports = { ShiftStore, check };
