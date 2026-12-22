'use strict';
/*
 * "Last opened" log (Luis asked): one line each time the shift lead's code opens Shift Board, or comes back to it
 * after 10 minutes away (shift.js decides when a visit starts and sends it the same way for both codes).
 * Only the lead's code is logged (routes/shift.js drops Luis's own opens); only his Developer page shows it
 * (GET /api/shift/dev/opens, owner only), and nothing about it appears on her pages.
 * Kept in shift-opens.json next to the other data files (never in git), oldest first, at most MAX_KEPT lines;
 * the app's daily backups include it. Each line: { at: ISO time, how: 'app' | 'browser', device }.
 * No IP address, page or anything else is kept.
 */
const fs = require('fs');
const { writeAtomic } = require('./shiftstore');

const MAX_KEPT = 200;
const PER_CALL = 10; // opens queued on the phone while it was offline, sent at once
const MAX_BACK = 3 * 86400e3; // an open queued offline counts at its own time if it is at most 3 days old
const SAME_VISIT = 2 * 60e3; // two opens this close are one
const HOW = ['app', 'browser'];
const DEVICES = ['iPhone', 'iPad', 'Android', 'Mac', 'Windows', 'Other'];
const okItem = (x) => x && typeof x.at === 'string' && Number.isFinite(Date.parse(x.at));

class OpenLog {
  constructor(opts) {
    this.file = opts.file;
    this.reload();
  }

  reload() {
    let d = null;
    try { d = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch (e) { /* none yet, or broken: start empty */ }
    this.items = d && Array.isArray(d.items) ? d.items.filter(okItem) : [];
  }

  /* list: [{ at: ms, how, device }] from the phone. Returns how many were new. */
  add(list) {
    const now = Date.now();
    let added = 0;
    (Array.isArray(list) ? list.slice(-PER_CALL) : []).forEach((o) => {
      if (!o || typeof o !== 'object') return;
      let t = Number(o.at);
      if (!Number.isFinite(t) || t < now - MAX_BACK || t > now + 60e3) t = now; // a phone clock far off: now
      t = Math.min(t, now);
      if (this.items.some((x) => Math.abs(Date.parse(x.at) - t) < SAME_VISIT)) return;
      this.items.push({ at: new Date(t).toISOString(), how: HOW.includes(o.how) ? o.how : 'browser', device: DEVICES.includes(o.device) ? o.device : 'Other' });
      added++;
    });
    if (!added) return 0;
    this.items.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    if (this.items.length > MAX_KEPT) this.items = this.items.slice(-MAX_KEPT);
    try { writeAtomic(this.file, JSON.stringify({ items: this.items, savedAt: new Date().toISOString() })); }
    catch (e) { console.error('Shift Board opens: could not save:', e.message); }
    return added;
  }

  /* newest first */
  recent(n) { return this.items.slice(-n).reverse(); }
}

module.exports = { OpenLog };
