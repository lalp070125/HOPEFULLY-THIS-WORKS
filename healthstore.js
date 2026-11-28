'use strict';
/* Daily health numbers pushed from an iPhone Shortcut (Apple Health -> this server). Last 90 days, one record per day.
   Any subset of fields is accepted, so a Shortcut can send what it has and fill in the rest later. */
const fs = require('fs');
const path = require('path');

const MAX_DAYS = 90;
const LIMITS = {
  steps: [0, 100000], activeKcal: [0, 10000], exerciseMin: [0, 1440],
  restingHR: [20, 250], avgHR: [20, 250], lastHR: [20, 250],
  sleepHours: [0, 24], workoutMin: [0, 1440], workoutCount: [0, 50],
};

class HealthStore {
  constructor(opts) {
    this.file = opts.file;
    this.tz = opts.tz || 'America/Tijuana';
    this.days = {};
    try { const j = JSON.parse(fs.readFileSync(this.file, 'utf8')); if (j && typeof j === 'object') this.days = j; } catch (e) { /* none yet */ }
  }

  reload() {
    try { const j = JSON.parse(fs.readFileSync(this.file, 'utf8')); this.days = j && typeof j === 'object' ? j : {}; } catch (e) { this.days = {}; }
  }

  today() { return new Intl.DateTimeFormat('en-CA', { timeZone: this.tz }).format(new Date()); }

  update(body) {
    let date = typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : this.today();
    const rec = Object.assign({}, this.days[date]);
    let n = 0;
    for (const k of Object.keys(LIMITS)) {
      if (body[k] === undefined || body[k] === null || body[k] === '') continue;
      const v = Number(body[k]); // Shortcuts often sends numbers as text
      if (!isFinite(v) || v < LIMITS[k][0] || v > LIMITS[k][1]) continue;
      rec[k] = Math.round(v * 10) / 10;
      n++;
    }
    if (!n) { const e = new Error('No valid health numbers in that request.'); e.code = 'BAD_REQUEST'; throw e; }
    rec.syncedAt = Date.now();
    this.days[date] = rec;
    const keys = Object.keys(this.days).sort();
    while (keys.length > MAX_DAYS) delete this.days[keys.shift()];
    try { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file, JSON.stringify(this.days)); } catch (e) { console.error('Health save failed:', e.message); }
    return Object.assign({ date }, rec);
  }

  /* newest first */
  list(n) {
    return Object.keys(this.days).sort().reverse().slice(0, n || 14).map((d) => Object.assign({ date: d }, this.days[d]));
  }
}

module.exports = { HealthStore };
