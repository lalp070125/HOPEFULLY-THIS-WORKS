'use strict';
/*
 * Daily history for the Stats > Trends view.
 * Every few minutes the server calls sample(); that overwrites today's record with the latest numbers,
 * so one record per day (Pacific by default) builds up: lights-on time, requests, errors, latency, memory,
 * Railway period usage, open/done tasks and cars per stage. Last 400 days kept.
 * Saved next to the other data files, so it survives redeploys only if that folder is on the Railway volume.
 */
const fs = require('fs');
const path = require('path');

const MAX_DAYS = 400;

class HistoryStore {
  constructor(opts) {
    this.file = opts.file;
    this.tz = opts.tz || 'America/Tijuana';
    this.days = {};
    this.dirty = false;
    this.timer = null;
    this.reload();
  }

  reload() {
    try {
      const j = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.days = j && typeof j === 'object' && j.days && typeof j.days === 'object' ? j.days : {};
    } catch (e) { this.days = {}; }
  }

  today() { return new Intl.DateTimeFormat('en-CA', { timeZone: this.tz }).format(new Date()); }

  /* sample: plain numbers only. Merges into today's record (a missing field never erases an earlier one). */
  record(sample) {
    const day = this.today();
    const rec = this.days[day] || (this.days[day] = {});
    for (const k of Object.keys(sample || {})) {
      const v = sample[k];
      if (v === null || v === undefined) continue;
      if (typeof v === 'number' && isFinite(v)) rec[k] = Math.round(v * 1000) / 1000;
      else if (typeof v === 'string') rec[k] = v.slice(0, 40);
      else if (v && typeof v === 'object' && !Array.isArray(v)) rec[k] = v;
    }
    rec.at = Date.now();
    const keys = Object.keys(this.days).sort();
    while (keys.length > MAX_DAYS) delete this.days[keys.shift()];
    this.dirty = true;
  }

  /* oldest first, last n days that have a record */
  list(n) {
    const keys = Object.keys(this.days).sort().slice(-Math.max(1, Math.min(MAX_DAYS, n || 30)));
    return keys.map((d) => Object.assign({ date: d }, this.days[d]));
  }

  save() {
    if (!this.dirty) return;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify({ days: this.days }), { mode: 0o600 });
      this.dirty = false;
    } catch (e) { console.error('Could not save history:', e.message); }
  }

  /* collect: () => sample object. Samples right away and then every 5 minutes; saves each time. */
  start(collect) {
    const tick = () => { try { this.record(collect()); this.save(); } catch (e) { console.error('History sample failed:', e.message); } };
    setTimeout(tick, 5000).unref();
    this.timer = setInterval(tick, 5 * 60 * 1000);
    if (this.timer.unref) this.timer.unref();
  }
}

module.exports = { HistoryStore };
