'use strict';
/*
 * Shift Board data: one JSON document in shift.json next to the other data files (never in git: it holds
 * coworkers' names and scores). The page does the planning; the server keeps the document, checks its shape
 * and size, and gives each save a version number so two phones cannot silently overwrite each other.
 * Changes made on Luis's Developer page first save a copy of the team, settings and rules in
 * shift-history.json (the last KEEP copies), so they can be undone.
 *
 * Keeping the data safe:
 * - Every write goes to a temp file that is flushed to disk and then renamed over the old file, so a crash
 *   leaves the old file or the new one, never half of one.
 * - shift-backups/ holds a copy of each of the last SAVES_KEPT saves and, for DAYS_KEPT days, the data as it
 *   was before the first save of each Pacific day (a bad day cannot spoil its own copy).
 * - When it loads (start, or after a restore), a missing or broken shift.json is replaced by itself with the
 *   newest good copy from shift-backups/ or from the app's daily backups in backups/. A broken file is kept
 *   aside as shift.json.broken-<time>, never deleted.
 * All of this lives on the same Railway volume: it does not help if the whole volume is lost.
 */
const fs = require('fs');
const path = require('path');

const MAX_BYTES = 2 * 1024 * 1024;
const KEEP = 15; // saved copies for undo
const SAVES_KEPT = 10; // the last saves, in shift-backups/
const DAYS_KEPT = 14; // one copy a day
const BROKEN_KEPT = 3;
const TZ = 'America/Tijuana';

/* temp file, flushed to disk, then renamed over the old one (a rename is all or nothing) */
function writeAtomic(file, text) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmp = file + '.' + process.pid + '.tmp', buf = Buffer.from(text, 'utf8');
  let fd = null;
  try {
    fd = fs.openSync(tmp, 'w', 0o600);
    for (let off = 0; off < buf.length;) off += fs.writeSync(fd, buf, off, buf.length - off);
    fs.fsyncSync(fd);
    fs.closeSync(fd); fd = null;
    fs.renameSync(tmp, file);
  } catch (e) {
    if (fd != null) try { fs.closeSync(fd); } catch (x) { /* ignore */ }
    try { fs.unlinkSync(tmp); } catch (x) { /* ignore */ }
    throw e;
  }
  try { const d = fs.openSync(dir, 'r'); try { fs.fsyncSync(d); } finally { fs.closeSync(d); } } catch (e) { /* not every file system allows it */ }
}
const copy = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const stamp = () => new Date().toISOString().replace(/[-:.]/g, '');
/* a saved Shift Board file that can be used: it parses and holds a document with a people list (loose on purpose) */
const usable = (d) => !!(d && d.doc && typeof d.doc === 'object' && !Array.isArray(d.doc) && Array.isArray(d.doc.people) && d.doc.plans && typeof d.doc.plans === 'object');
function readJson(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return undefined; } }
function keepAside(file) { // a broken file is renamed, not deleted; only the newest few are kept
  try { fs.renameSync(file, file + '.broken-' + stamp()); } catch (e) { return; }
  try {
    const dir = path.dirname(file), base = path.basename(file) + '.broken-';
    fs.readdirSync(dir).filter((f) => f.startsWith(base)).sort().reverse().slice(BROKEN_KEPT).forEach((f) => { try { fs.unlinkSync(path.join(dir, f)); } catch (e) { /* ignore */ } });
  } catch (e) { /* ignore */ }
}

class ShiftStore {
  constructor(opts) {
    this.file = opts.file;
    const dir = path.dirname(opts.file);
    this.histFile = opts.histFile || path.join(dir, 'shift-history.json');
    this.backupDir = opts.backupDir || path.join(dir, 'shift-backups');
    this.appBackupDir = opts.appBackupDir || path.join(dir, 'backups'); // the whole app's daily backups (backups.js)
    this.recovered = null;
    this.reload();
  }

  reload() {
    const there = fs.existsSync(this.file);
    let d = there ? readJson(this.file) : undefined;
    if (!usable(d)) {
      const found = this.newestGood();
      if (there) keepAside(this.file); // broken: kept, never deleted
      if (found) {
        d = found.data;
        try { writeAtomic(this.file, JSON.stringify(d)); } catch (e) { console.error('Shift Board: could not write the recovered copy:', e.message); }
        this.recovered = { at: new Date().toISOString(), why: there ? 'broken' : 'missing', from: found.name, savedAt: d.savedAt || null };
        console.error('Shift Board: shift.json was ' + this.recovered.why + ', so the newest good copy (' + found.name + ', saved ' + (d.savedAt || '?') + ') was put back.');
      } else {
        d = null;
        if (there) console.error('Shift Board: shift.json was broken and no good copy was found. It was kept aside; starting empty.');
      }
    }
    this.doc = d ? d.doc : null;
    this.version = d && Number.isInteger(d.version) ? d.version : 0;
    this.savedAt = d && d.savedAt || null;
    const h = fs.existsSync(this.histFile) ? readJson(this.histFile) : null;
    if (h === undefined || (h && !Array.isArray(h.items))) keepAside(this.histFile);
    this.hist = h && Array.isArray(h.items) ? h.items.filter((x) => x && x.id && x.part) : [];
  }

  /* every good copy we have (shift-backups/ and the app's daily backups), newest save first */
  copies() {
    const out = [];
    const add = (name, data, file) => {
      if (!usable(data)) return;
      let t = Date.parse(data.savedAt || '');
      if (!Number.isFinite(t)) try { t = fs.statSync(file).mtimeMs; } catch (e) { t = 0; }
      out.push({ name, data, t });
    };
    try { fs.readdirSync(this.backupDir).filter((f) => /^(save|day)-[\w-]+\.json$/.test(f)).forEach((f) => { const file = path.join(this.backupDir, f); add('shift-backups/' + f, readJson(file), file); }); } catch (e) { /* none yet */ }
    try {
      fs.readdirSync(this.appBackupDir).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).forEach((f) => {
        const file = path.join(this.appBackupDir, f), b = readJson(file);
        add('backups/' + f, b && b.files && b.files['shift.json'], file);
      });
    } catch (e) { /* none yet */ }
    return out.sort((a, b) => b.t - a.t || (b.data.version || 0) - (a.data.version || 0));
  }
  newestGood() { return this.copies()[0] || null; }

  /* what Luis's Developer page shows about the safety copies */
  backupStatus() {
    let files = [];
    try { files = fs.readdirSync(this.backupDir); } catch (e) { /* none yet */ }
    const saves = files.filter((f) => /^save-/.test(f)).sort(), days = files.filter((f) => /^day-/.test(f)).sort();
    const newest = saves.length ? readJson(path.join(this.backupDir, saves[saves.length - 1])) : null;
    return { saves: saves.length, savesKept: SAVES_KEPT, days: days.length, daysKept: DAYS_KEPT,
      newest: newest && newest.savedAt || null, oldestDay: days.length ? days[0].slice(4, 14) : null, recovered: this.recovered };
  }

  /* before a save: the first save of a Pacific day keeps how things were; after a save: a copy of it */
  backupBefore() {
    if (!this.doc) return;
    const file = path.join(this.backupDir, 'day-' + today() + '.json');
    if (fs.existsSync(file)) return;
    try {
      writeAtomic(file, JSON.stringify({ doc: this.doc, version: this.version, savedAt: this.savedAt }));
      this.prune(/^day-\d{4}-\d{2}-\d{2}\.json$/, DAYS_KEPT);
    } catch (e) { console.error('Shift Board: daily copy failed:', e.message); }
  }
  backupAfter(text) {
    try {
      writeAtomic(path.join(this.backupDir, 'save-' + stamp() + '-v' + this.version + '.json'), text);
      this.prune(/^save-[\w-]+\.json$/, SAVES_KEPT);
    } catch (e) { console.error('Shift Board: save copy failed:', e.message); }
  }
  prune(re, keep) {
    try { fs.readdirSync(this.backupDir).filter((f) => re.test(f)).sort().reverse().slice(keep).forEach((f) => { try { fs.unlinkSync(path.join(this.backupDir, f)); } catch (e) { /* ignore */ } }); } catch (e) { /* ignore */ }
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
    const savedAt = new Date().toISOString(), text = JSON.stringify({ doc, version: this.version + 1, savedAt });
    if (text.length > MAX_BYTES) return { status: 413, error: 'Too much data' };
    this.backupBefore();
    try {
      writeAtomic(this.file, text);
    } catch (e) {
      console.error('Could not save Shift Board:', e.message);
      return { status: 500, error: 'Could not save' };
    }
    this.doc = doc; this.version += 1; this.savedAt = savedAt;
    this.backupAfter(text);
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
    if (c.study != null && (!Array.isArray(c.study) || c.study.length > 10)) return 'config.study must be a list of up to 10';
    for (const x of c.study || []) if (!x || typeof x !== 'object' || JSON.stringify(x).length > 900) return 'Each study page needs a short title and link';
    // who leads (Developer > Who leads): the stand manager's and the shift lead's person ids
    if (c.roles != null && (typeof c.roles !== 'object' || Array.isArray(c.roles) || Object.values(c.roles).some((v) => typeof v !== 'string' || v.length > 40))) return 'config.roles must name people by id';
  }
  return null;
}

module.exports = { ShiftStore, check, writeAtomic, keepAside };
