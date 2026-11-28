'use strict';
/* Claude plan usage numbers (session % and weekly %). There is no official API for these, so they are pushed in:
   by the app's + sheet, by Claude through the connector (from a screenshot of Settings > Usage), or by a Shortcut. */
const fs = require('fs');
const path = require('path');

const pct = (v) => (typeof v === 'number' && isFinite(v) ? Math.max(0, Math.min(100, v)) : null);
const ts = (v) => (typeof v === 'number' && isFinite(v) && v > Date.now() - 86400000 && v < Date.now() + 40 * 86400000 ? v : null);
const mins = (v) => (typeof v === 'number' && isFinite(v) && v >= 0 && v <= 60 * 24 * 40 ? Date.now() + v * 60000 : null);

class UsageStore {
  constructor(opts) {
    this.file = opts.file;
    this.usage = null;
    try { const j = JSON.parse(fs.readFileSync(this.file, 'utf8')); if (j && typeof j.updatedAt === 'number') this.usage = j; } catch (e) { /* none yet */ }
  }

  reload() {
    try { const j = JSON.parse(fs.readFileSync(this.file, 'utf8')); this.usage = j && typeof j.updatedAt === 'number' ? j : null; } catch (e) { this.usage = null; }
  }

  get() { return this.usage; }

  /* in: sessionPct, weeklyPct, sessionResetAt, weeklyResetAt (ms), or sessionResetsInMin, weeklyResetsInMin */
  update(i) {
    const cur = this.usage || {};
    const next = {
      sessionPct: pct(i.sessionPct) != null ? pct(i.sessionPct) : cur.sessionPct,
      weeklyPct: pct(i.weeklyPct) != null ? pct(i.weeklyPct) : cur.weeklyPct,
      sessionResetAt: ts(i.sessionResetAt) || mins(i.sessionResetsInMin) || cur.sessionResetAt,
      weeklyResetAt: ts(i.weeklyResetAt) || mins(i.weeklyResetsInMin) || cur.weeklyResetAt,
      updatedAt: Date.now(),
    };
    if ([next.sessionPct, next.weeklyPct, next.sessionResetAt, next.weeklyResetAt].some((v) => typeof v !== 'number')) {
      const e = new Error('Need session %, weekly % and both reset times the first time.');
      e.code = 'BAD_REQUEST';
      throw e;
    }
    this.usage = next;
    try { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file, JSON.stringify(next)); } catch (e) { console.error('Usage save failed:', e.message); }
    return next;
  }
}

module.exports = { UsageStore };
