'use strict';
/*
 * Phone alerts, checked once a minute on the server:
 *  - heat: feels-like reaches the heat alert you set (next 12 hours), once a day
 *  - Railway: spend passes 80% and 95% of the included amount, once per billing period each
 *  - Claude usage: session or weekly passes 80%, once per window
 * (The server cannot tell you it is offline, because it would be the one that is down.)
 */
const CHECK_MS = 60 * 1000;
const CLAUDE_AT = 80;
const RAILWAY_AT = [80, 95];

class Alerts {
  constructor(ctx, push) {
    this.ctx = ctx;
    this.push = push;
    this.tz = process.env.SCHEDULE_TZ || 'America/Tijuana';
    this.timer = null;
  }

  start() {
    if (this.timer) return;
    setTimeout(() => this.check().catch(() => {}), 45 * 1000);
    this.timer = setInterval(() => this.check().catch((e) => console.error('Alert check failed:', e && e.message)), CHECK_MS);
    if (this.timer.unref) this.timer.unref();
  }

  day() { return new Intl.DateTimeFormat('en-CA', { timeZone: this.tz }).format(new Date()); }
  deg(c) {
    const p = this.push.prefs();
    return p.units === 'f' ? Math.round(c * 9 / 5 + 32) + '°F' : Math.round(c) + '°C';
  }
  hour(t) { const h = parseInt(String(t).slice(11, 13), 10); return (h % 12 || 12) + (h < 12 ? ' AM' : ' PM'); }

  async check() {
    if (!this.push.count()) return;
    await this.heat();
    this.railway();
    this.claude();
  }

  async heat() {
    const w = await this.ctx.weather.get(false);
    if (!w || !w.current) return;
    const limit = this.push.prefs().heatC;
    let peak = w.current.feels, at = null;
    (w.hourly || []).slice(0, 12).forEach((h) => { if (h.feels != null && (peak == null || h.feels > peak)) { peak = h.feels; at = h.t; } });
    if (peak == null || peak < limit) return;
    const key = 'heat:' + this.day();
    if (!this.push.once(key)) return;
    const ok = await this.push.send({ title: 'Heat alert', body: 'Feels like ' + this.deg(peak) + (at ? ' around ' + this.hour(at) : ' now') + ' in ' + (w.place || 'Mexicali') + '.', tag: 'heat', url: '/' });
    if (!ok) this.push.forget(key);
  }

  railway() {
    const r = this.ctx.railway.snapshot();
    if (!r || !r.included || typeof r.used !== 'number') return;
    const pct = r.used / r.included * 100;
    const period = r.periodStart || ('est-' + this.day().slice(0, 7));
    RAILWAY_AT.filter((l) => pct >= l).slice(-1).forEach((level) => {
      const key = 'railway:' + period + ':' + level;
      if (!this.push.once(key)) return;
      this.push.send({ title: 'Railway spend at ' + level + '%', body: '$' + r.used.toFixed(2) + ' of the $' + r.included + ' included.', tag: 'railway', url: '/' })
        .then((ok) => { if (!ok) this.push.forget(key); });
    });
  }

  claude() {
    const u = this.ctx.usageStore.get();
    if (!u) return;
    [['session', u.sessionPct, u.sessionResetAt, 'Claude session'], ['week', u.weeklyPct, u.weeklyResetAt, 'Claude weekly limit']].forEach((x) => {
      if (typeof x[1] !== 'number' || x[1] < CLAUDE_AT || !x[2] || x[2] < Date.now()) return;
      const key = 'claude:' + x[0] + ':' + Math.round(x[2] / 3600000); // the reset time shifts by minutes whenever the numbers are updated, so round it to the hour
      if (!this.push.once(key)) return;
      this.push.send({ title: x[3] + ' at ' + Math.round(x[1]) + '%', body: 'Resets ' + new Date(x[2]).toLocaleString('en-US', { timeZone: this.tz, weekday: 'short', hour: 'numeric', minute: '2-digit' }) + ' Pacific.', tag: 'claude-' + x[0], url: '/' })
        .then((ok) => { if (!ok) this.push.forget(key); });
    });
  }
}

module.exports = { Alerts };
