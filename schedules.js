// Daily on/off schedules per light. Lives on the server, so it keeps running when the app is closed.
// Times are "HH:MM" in SCHEDULE_TZ (default America/Tijuana = Pacific). Saved next to the Hubspace session file.
const fs = require('fs');
const path = require('path');

const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

class Schedules {
  constructor(opts) {
    this.file = opts.file;
    this.tz = opts.tz || 'America/Tijuana';
    this.run = opts.run; // async (lightId, { on }) => void
    this.now = opts.now || (() => new Date());
    this.data = {};
    try { this.data = JSON.parse(fs.readFileSync(this.file, 'utf8')) || {}; } catch (e) { this.data = {}; }
    this.timer = null;
    this.busy = false;
  }

  reload() {
    try { this.data = JSON.parse(fs.readFileSync(this.file, 'utf8')) || {}; } catch (e) { this.data = {}; }
  }

  save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.data), { mode: 0o600 });
    } catch (e) { console.error('Could not save schedules:', e.message); }
  }

  publicOf(s) { return { enabled: !!s.enabled, from: s.from, to: s.to }; }

  all() {
    const out = {};
    for (const id of Object.keys(this.data)) out[id] = this.publicOf(this.data[id]);
    return out;
  }

  set(id, patch) {
    const cur = this.data[id] || { enabled: false, from: '20:00', to: '23:50' };
    const next = Object.assign({}, cur);
    if (typeof patch.enabled === 'boolean') next.enabled = patch.enabled;
    if (patch.from !== undefined) { if (!HM.test(patch.from)) throw badRequest('Pick a valid start time.'); next.from = patch.from; }
    if (patch.to !== undefined) { if (!HM.test(patch.to)) throw badRequest('Pick a valid end time.'); next.to = patch.to; }
    if (next.from === next.to) throw badRequest('Start and end time must be different.');
    this.data[id] = next;
    this.save();
    return this.publicOf(next);
  }

  // Current day + HH:MM in the schedule time zone
  clock() {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: this.tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    }).formatToParts(this.now());
    const g = (t) => parts.find((p) => p.type === t).value;
    return { day: g('year') + '-' + g('month') + '-' + g('day'), hm: g('hour') + ':' + g('minute') };
  }

  async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      const { day, hm } = this.clock();
      for (const id of Object.keys(this.data)) {
        const s = this.data[id];
        if (!s.enabled) continue;
        for (const [edge, on] of [['from', true], ['to', false]]) {
          const key = day + ' ' + hm;
          if (s[edge] !== hm || s['last_' + edge] === key) continue;
          try {
            await this.run(id, { on });
            s['last_' + edge] = key; // only after it worked, so a failure retries on the next tick this minute
            this.save();
          } catch (e) { console.error('Schedule could not run:', id, edge, e && (e.code || e.message)); }
        }
      }
    } finally { this.busy = false; }
  }

  // The next on/off change across all enabled schedules: { id, edge: 'on'|'off', hm, inMin } or null
  next() {
    const { hm } = this.clock();
    const nowMin = Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3));
    let best = null;
    for (const id of Object.keys(this.data)) {
      const s = this.data[id];
      if (!s.enabled) continue;
      for (const [edge, label] of [['from', 'on'], ['to', 'off']]) {
        const t = Number(s[edge].slice(0, 2)) * 60 + Number(s[edge].slice(3));
        const inMin = (t - nowMin + 1440) % 1440 || 1440;
        if (!best || inMin < best.inMin) best = { id, edge: label, hm: s[edge], inMin };
      }
    }
    return best;
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => { this.tick().catch(() => {}); }, 15000);
    if (this.timer.unref) this.timer.unref();
  }
}

function badRequest(message) {
  const e = new Error(message);
  e.code = 'BAD_REQUEST';
  return e;
}

module.exports = { Schedules };
