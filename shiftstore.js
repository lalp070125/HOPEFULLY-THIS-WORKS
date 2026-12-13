'use strict';
/*
 * Shift Board data: one JSON document in shift.json next to the other data files (never in git: it holds
 * coworkers' names and scores). The page does the planning; the server keeps the document, checks its shape
 * and size, and gives each save a version number so two phones cannot silently overwrite each other.
 */
const fs = require('fs');
const path = require('path');

const MAX_BYTES = 2 * 1024 * 1024;

class ShiftStore {
  constructor(opts) {
    this.file = opts.file;
    this.reload();
  }

  reload() {
    let d = null;
    try { d = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (e) {}
    this.doc = d && d.doc && typeof d.doc === 'object' ? d.doc : null;
    this.version = d && Number.isInteger(d.version) ? d.version : 0;
    this.savedAt = d && d.savedAt || null;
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
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, text, { mode: 0o600 });
      fs.renameSync(tmp, this.file);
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
  return null;
}

module.exports = { ShiftStore, check };
