'use strict';
/*
 * Routines for the Automations page: Coming Home, Leave Home, Good Morning, Good Night.
 * Each one sets every light the same way. Coming Home and Leave Home run when tapped; Good Morning and
 * Good Night can also run by themselves every day at a set time (SCHEDULE_TZ, Pacific by default).
 * They run on the server, so they work with the app closed. Saved next to the other data files.
 */
const fs = require('fs');
const path = require('path');

const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
const ROUTINES = {
  home: { name: 'Coming Home', patch: { on: true, brightness: 70, temperature: 2700 } },
  leave: { name: 'Leave Home', patch: { on: false } },
  morning: { name: 'Good Morning', patch: { on: true, brightness: 100, temperature: 5000 }, at: '07:00' },
  night: { name: 'Good Night', patch: { on: true, brightness: 10, temperature: 2200 }, at: '22:30' },
};

class Routines {
  constructor(opts) {
    this.file = opts.file;
    this.tz = opts.tz || 'America/Tijuana';
    this.run = opts.run; // async (patch) => void: sets every light
    this.now = opts.now || (() => new Date());
    this.data = {};
    this.reload();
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
    } catch (e) { console.error('Could not save routines:', e.message); }
  }

  state(key) {
    const def = ROUTINES[key];
    const s = this.data[key] || {};
    const out = { name: def.name, patch: def.patch, timed: !!def.at, lastRun: s.lastRun || null };
    if (def.at) { out.enabled = !!s.enabled; out.at = HM.test(s.at || '') ? s.at : def.at; }
    return out;
  }

  all() {
    const out = {};
    for (const key of Object.keys(ROUTINES)) out[key] = this.state(key);
    return out;
  }

  set(key, patch) {
    const def = ROUTINES[key];
    if (!def) throw coded('NOT_FOUND', 'No such routine.');
    if (!def.at) throw coded('BAD_REQUEST', def.name + ' runs when you tap it.');
    const s = Object.assign({}, this.data[key]);
    if (typeof patch.enabled === 'boolean') s.enabled = patch.enabled;
    if (patch.at !== undefined) { if (!HM.test(patch.at)) throw coded('BAD_REQUEST', 'Pick a valid time.'); s.at = patch.at; }
    this.data[key] = s;
    this.save();
    return this.state(key);
  }

  async runNow(key) {
    const def = ROUTINES[key];
    if (!def) throw coded('NOT_FOUND', 'No such routine.');
    await this.run(def.patch);
    this.data[key] = Object.assign({}, this.data[key], { lastRun: this.now().toISOString() });
    this.save();
    return this.state(key);
  }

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
      for (const key of Object.keys(ROUTINES)) {
        const st = this.state(key);
        if (!st.timed || !st.enabled || st.at !== hm) continue;
        const s = this.data[key] || {};
        if (s.lastAuto === day + ' ' + hm) continue;
        try {
          await this.run(ROUTINES[key].patch);
          this.data[key] = Object.assign({}, s, { lastAuto: day + ' ' + hm, lastRun: this.now().toISOString() }); // only after it worked
          this.save();
        } catch (e) { console.error('Routine could not run:', key, e && (e.code || e.message)); }
      }
    } finally { this.busy = false; }
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => { this.tick().catch(() => {}); }, 15000);
    if (this.timer.unref) this.timer.unref();
  }
}

function coded(code, message) {
  const e = new Error(message);
  e.code = code;
  return e;
}

module.exports = { Routines, ROUTINES };
