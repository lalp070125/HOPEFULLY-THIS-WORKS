'use strict';
/*
 * Requests from Shift Board: fix requests and questions the shift lead types on Shift Board for Luis.
 * Kept in shift-requests.json next to the other data files (never in git: the text can name coworkers).
 * Shift Board adds them and sees its own list with what is done; Luis's HOME app (APP_PIN only) lists them
 * and marks them done.
 *
 * Saved the same safe way as shift.json (see shiftstore.js):
 * - every write is a temp file, flushed to disk and renamed over the old one;
 * - shift-backups/ keeps the last SAVES_KEPT saves (requests-save-*) and, for DAYS_KEPT days, the list as it
 *   was before the first change of each Pacific day (requests-day-*);
 * - on load, a missing or broken file is replaced by itself with the newest good copy (from shift-backups/ or
 *   the app's daily backups/); a broken file is kept aside as shift-requests.json.broken-<time>.
 */
const fs = require('fs');
const path = require('path');
const { writeAtomic, keepAside } = require('./shiftstore');

const MAX_TEXT = 1000;
const MAX_WHERE = 80;
const MAX_ITEMS = 300; // past that, the oldest done ones go first
const PER_DAY = 40; // new requests a Pacific day
const SAVES_KEPT = 10;
const DAYS_KEPT = 14;
const TZ = 'America/Tijuana';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const dayOf = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(iso));
const stamp = () => new Date().toISOString().replace(/[-:.]/g, '');
const usable = (d) => !!(d && typeof d === 'object' && Array.isArray(d.items));
function readJson(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return undefined; } }
/* plain text: no control characters except new lines, trimmed, at most max characters */
const clean = (v, max) => String(v == null ? '' : v).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
const okItem = (x) => x && typeof x.id === 'string' && typeof x.text === 'string' && typeof x.at === 'string';

class RequestStore {
  constructor(opts) {
    this.file = opts.file;
    const dir = path.dirname(opts.file);
    this.backupDir = opts.backupDir || path.join(dir, 'shift-backups');
    this.appBackupDir = opts.appBackupDir || path.join(dir, 'backups');
    this.recovered = null;
    this.reload();
  }

  reload() {
    const there = fs.existsSync(this.file);
    let d = there ? readJson(this.file) : undefined;
    if (there && !usable(d)) {
      const found = this.newestGood();
      keepAside(this.file);
      d = found ? found.data : null;
      if (found) {
        try { writeAtomic(this.file, JSON.stringify(d)); } catch (e) { console.error('Shift Board requests: could not write the recovered copy:', e.message); }
        this.recovered = { at: new Date().toISOString(), why: 'broken', from: found.name };
      }
      console.error('Shift Board requests: shift-requests.json was broken; ' + (found ? 'put back ' + found.name : 'no good copy, starting empty') + '.');
    } else if (!there) {
      const found = this.newestGood(); // the file went missing but copies exist: put the newest back
      if (found) {
        d = found.data;
        try { writeAtomic(this.file, JSON.stringify(d)); } catch (e) { console.error('Shift Board requests: could not write the recovered copy:', e.message); }
        this.recovered = { at: new Date().toISOString(), why: 'missing', from: found.name };
        console.error('Shift Board requests: shift-requests.json was missing; put back ' + found.name + '.');
      }
    }
    this.items = d && Array.isArray(d.items) ? d.items.filter(okItem) : [];
    this.savedAt = d && d.savedAt || null;
  }

  /* good copies from shift-backups/ and the app's daily backups, newest first */
  copies() {
    const out = [];
    const add = (name, data, file) => {
      if (!usable(data)) return;
      let t = Date.parse(data.savedAt || '');
      if (!Number.isFinite(t)) try { t = fs.statSync(file).mtimeMs; } catch (e) { t = 0; }
      out.push({ name, data, t });
    };
    try { fs.readdirSync(this.backupDir).filter((f) => /^requests-(save|day)-[\w-]+\.json$/.test(f)).forEach((f) => { const file = path.join(this.backupDir, f); add('shift-backups/' + f, readJson(file), file); }); } catch (e) { /* none yet */ }
    try {
      fs.readdirSync(this.appBackupDir).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).forEach((f) => {
        const file = path.join(this.appBackupDir, f), b = readJson(file);
        add('backups/' + f, b && b.files && b.files['shift-requests.json'], file);
      });
    } catch (e) { /* none yet */ }
    return out.sort((a, b) => b.t - a.t);
  }
  newestGood() { return this.copies()[0] || null; }

  prune(re, keep) {
    try { fs.readdirSync(this.backupDir).filter((f) => re.test(f)).sort().reverse().slice(keep).forEach((f) => { try { fs.unlinkSync(path.join(this.backupDir, f)); } catch (e) { /* ignore */ } }); } catch (e) { /* ignore */ }
  }

  /* write the list: the day's first change keeps how it was, then the file, then a copy of the save */
  save(items) {
    const savedAt = new Date().toISOString(), text = JSON.stringify({ items, savedAt });
    const day = path.join(this.backupDir, 'requests-day-' + today() + '.json');
    if (this.savedAt && !fs.existsSync(day)) {
      try { writeAtomic(day, JSON.stringify({ items: this.items, savedAt: this.savedAt })); this.prune(/^requests-day-\d{4}-\d{2}-\d{2}\.json$/, DAYS_KEPT); }
      catch (e) { console.error('Shift Board requests: daily copy failed:', e.message); }
    }
    try { writeAtomic(this.file, text); }
    catch (e) { console.error('Could not save Shift Board requests:', e.message); return false; }
    this.items = items; this.savedAt = savedAt;
    try { writeAtomic(path.join(this.backupDir, 'requests-save-' + stamp() + '.json'), text); this.prune(/^requests-save-[\w-]+\.json$/, SAVES_KEPT); }
    catch (e) { console.error('Shift Board requests: save copy failed:', e.message); }
    return true;
  }

  /* everything, newest first (Luis's HOME app) */
  list() { return this.items.slice().reverse().map((x) => Object.assign({}, x)); }
  open() { return this.items.filter((x) => !x.done).length; }

  /* what Shift Board shows the lead: her own requests and whether each is done (nothing else from Luis's side) */
  sent(n) { return this.items.slice(-(n || 20)).reverse().map((x) => ({ id: x.id, at: x.at, text: x.text, done: x.done || null })); }

  add(text, where) {
    const t = clean(text, MAX_TEXT);
    if (!t) return { status: 400, error: 'Type what you need first.' };
    const d = today();
    if (this.items.filter((x) => dayOf(x.at) === d).length >= PER_DAY) return { status: 429, error: 'That is a lot of requests for one day. Try again tomorrow.' };
    const item = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), at: new Date().toISOString(), text: t, where: clean(where, MAX_WHERE).replace(/\n/g, ' '), done: null };
    const items = this.items.concat([item]);
    while (items.length > MAX_ITEMS) { // the oldest done one goes first, else the oldest
      const i = items.findIndex((x) => x.done);
      items.splice(i >= 0 ? i : 0, 1);
    }
    if (!this.save(items)) return { status: 500, error: 'Could not save it. Try again.' };
    return { ok: true, item };
  }

  setDone(id, done) {
    const i = this.items.findIndex((x) => x.id === id);
    if (i < 0) return { status: 404, error: 'No such request' };
    const items = this.items.map((x) => Object.assign({}, x));
    items[i].done = done ? (items[i].done || new Date().toISOString()) : null;
    if (!this.save(items)) return { status: 500, error: 'Could not save it. Try again.' };
    return { ok: true, item: Object.assign({}, items[i]) };
  }

  /* take one off the list for good (Luis asked, e.g. a test request); older copies in shift-backups/ age out as usual */
  remove(id) {
    if (!this.items.some((x) => x.id === id)) return { status: 404, error: 'No such request' };
    if (!this.save(this.items.filter((x) => x.id !== id))) return { status: 500, error: 'Could not save it. Try again.' };
    return { ok: true };
  }
}

module.exports = { RequestStore, MAX_TEXT };
