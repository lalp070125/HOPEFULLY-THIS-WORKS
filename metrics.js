// Tiny in-house stats for the Home tab: Hubspace call latency (p95 per 4-hour block, Pacific by default),
// request/error counts and the last light command. Saved next to the session file so a redeploy keeps today's numbers.
const fs = require('fs');
const path = require('path');

const BLOCKS = 6;          // 6 blocks of 4 hours = one day
const KEEP_SAMPLES = 300;  // per endpoint per block

function p95(list) {
  if (!list.length) return null;
  const a = list.slice().sort((x, y) => x - y);
  return a[Math.max(0, Math.ceil(a.length * 0.95) - 1)];
}

class Metrics {
  constructor(opts) {
    this.file = opts.file;
    this.tz = opts.tz || 'America/Tijuana';
    this.now = opts.now || (() => new Date());
    this.data = { days: {}, lastCommand: null };
    try { this.data = Object.assign(this.data, JSON.parse(fs.readFileSync(this.file, 'utf8'))); } catch (e) { /* first run */ }
    this.startedAt = Date.now();
    this.dirty = false;
    this.timer = null;
  }

  // day key + hour in the metrics time zone
  clock(at) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: this.tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    }).formatToParts(at || this.now());
    const g = (t) => parts.find((p) => p.type === t).value;
    return { day: g('year') + '-' + g('month') + '-' + g('day'), hour: Number(g('hour')), minute: Number(g('minute')) };
  }

  today() {
    const { day } = this.clock();
    if (!this.data.days[day]) {
      this.data.days[day] = { lat: {}, req: 0, err: 0 };
      const keep = Object.keys(this.data.days).sort().slice(-3); // prune old days
      for (const k of Object.keys(this.data.days)) if (!keep.includes(k)) delete this.data.days[k];
    }
    return this.data.days[day];
  }

  latency(name, ms) {
    const d = this.today();
    const row = d.lat[name] || (d.lat[name] = Array.from({ length: BLOCKS }, () => []));
    const arr = row[Math.floor(this.clock().hour / 4)];
    arr.push(Math.round(ms));
    if (arr.length > KEEP_SAMPLES) arr.shift();
    this.dirty = true;
  }

  request(status) {
    const d = this.today();
    d.req += 1;
    if (status >= 500) d.err += 1;
    this.dirty = true;
  }

  // Called with every real light list from Hubspace: adds the time since the last list to each light that was on,
  // to today's total, to the current hour (Lights > Stats), and weighted by brightness (for the energy estimate)
  track(list) {
    const t = this.now().getTime();
    if (this.last) {
      const dt = Math.min((t - this.last.t) / 1000, 150); // a long gap (server asleep) is not counted
      if (dt > 0) {
        const d = this.today();
        const c = this.clock();
        const mid = this.clock(new Date(t - dt * 500)); // the hour this stretch mostly fell in
        const hour = mid.day === c.day ? mid.hour : 0;
        d.onSec = d.onSec || {};
        d.onBri = d.onBri || {};   // seconds on x brightness (0-1)
        d.onBriSec = d.onBriSec || {}; // seconds on while brightness was being tracked
        if (!d.onHr) { // per-hour tracking began part way through this day: the hours before it are unknown
          d.onHr = {};
          d.hrSince = Object.keys(d.onSec).length ? c.hour * 60 + c.minute : 0;
        }
        for (const id of Object.keys(this.last.on)) {
          d.onSec[id] = (d.onSec[id] || 0) + dt;
          d.onBri[id] = (d.onBri[id] || 0) + dt * this.last.on[id];
          d.onBriSec[id] = (d.onBriSec[id] || 0) + dt;
          const hr = d.onHr[id] || (d.onHr[id] = new Array(24).fill(0));
          hr[hour] += dt;
        }
        this.dirty = true;
      }
    }
    const on = {};
    for (const l of list) {
      if (l.on && l.available) on[l.id] = l.canDim && typeof l.brightness === 'number' ? Math.min(1, Math.max(0.01, l.brightness / 100)) : 1;
    }
    this.last = { t, on };
  }

  command(id) { this.data.lastCommand = { at: this.now().toISOString(), id }; this.dirty = true; }

  snapshot() {
    const d = this.today();
    const all = [];
    const rows = Object.keys(d.lat).sort().map((name) => {
      d.lat[name].forEach((b) => all.push(...b));
      return { name, blocks: d.lat[name].map(p95) };
    });
    const c = this.clock();
    const onSec = {};
    for (const id of Object.keys(d.onSec || {})) onSec[id] = Math.round(d.onSec[id]);
    const briPct = {}; // average brightness while on, today
    for (const id of Object.keys(d.onBriSec || {})) if (d.onBriSec[id] > 0) briPct[id] = Math.round(d.onBri[id] / d.onBriSec[id] * 100);
    const onHr = {};
    for (const id of Object.keys(d.onHr || {})) onHr[id] = d.onHr[id].map(Math.round);
    return { onSec, briPct, onHr, hrSince: d.onHr ? (d.hrSince || 0) : null, day: c.day, elapsedSec: c.hour * 3600 + c.minute * 60, rows, overall: p95(all), samples: all.length, requests: d.req, errors: d.err, block: Math.floor(this.clock().hour / 4), lastCommand: this.data.lastCommand };
  }

  save() {
    if (!this.dirty) return;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.data), { mode: 0o600 });
      this.dirty = false;
    } catch (e) { console.error('Could not save metrics:', e.message); }
  }

  start() {
    this.timer = setInterval(() => this.save(), 60000);
    if (this.timer.unref) this.timer.unref();
    const bye = () => { this.save(); process.exit(0); };
    process.on('SIGTERM', bye);
    process.on('SIGINT', bye);
  }
}

module.exports = { Metrics, p95 };
