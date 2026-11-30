'use strict';
/*
 * Phone alerts, checked once a minute on the server:
 *  - heat: feels-like reaches the heat alert you set (next 12 hours), once a day
 *  - Railway: spend passes 80% and 95% of the included amount, once per billing period each
 *  - Claude usage: session or weekly passes 80%, once per window
 *  - lights: a light is still on between 12:30 and 4:30 AM, once a night
 *  - Hubspace: the lights cannot be reached for 10 minutes, or the login failed or needs a code, once per problem
 *  - server errors: 5 or more in 10 minutes, at most once an hour
 *  - cars: a BajaMotors car sits too long in one stage (bought 7 days, repairing 14, listed 30), once per stage
 * Each kind can be switched off in Settings.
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
    this.errLog = []; // [time, server errors today] samples from the last few minutes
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

  /* minutes since midnight in the app's time zone */
  minutes() {
    const p = new Intl.DateTimeFormat('en-US', { timeZone: this.tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date());
    const g = (t) => Number(p.find((x) => x.type === t).value);
    return g('hour') * 60 + g('minute');
  }

  /* one alert failing must not stop the others */
  safe(name, fn) {
    try { return fn(); } catch (e) { console.error('Alert ' + name + ' failed:', e && e.message); }
  }

  /* send once per key; if the phone did not accept it, allow another try next minute */
  notify(key, payload) {
    if (!this.push.once(key)) return;
    if (this.ctx.activity) this.ctx.activity.log('alert', payload && payload.title ? payload.title : key);
    this.push.send(payload).then((ok) => { if (!ok) this.push.forget(key); }).catch(() => this.push.forget(key));
  }

  async check() {
    if (!this.push.count()) return;
    if (this.push.on('heat')) await this.heat();
    if (this.push.on('railway')) this.safe('railway', () => this.railway());
    if (this.push.on('claude')) this.safe('claude', () => this.claude());
    if (this.push.on('lights')) this.safe('lights', () => this.lightsLate());
    if (this.push.on('hubspace')) this.safe('hubspace', () => this.hubspace());
    if (this.push.on('errors')) this.safe('errors', () => this.errors());
    if (this.push.on('cars')) this.safe('cars', () => this.cars());
  }

  lightsLate() {
    const m = this.minutes();
    if (m < 30 || m >= 270) return; // only 12:30 to 4:30 AM
    const hs = this.ctx.hs;
    if (!hs || !hs.cache || Date.now() - hs.cache.at > 10 * 60 * 1000) return; // only trust a recent look at the lights
    const on = hs._publicList().filter((l) => l.on && l.available);
    if (!on.length) return;
    const names = on.map((l) => l.name).slice(0, 3).join(', ') + (on.length > 3 ? ' and ' + (on.length - 3) + ' more' : '');
    this.notify('lights:' + this.day(), { title: 'Lights still on', body: names + (on.length === 1 ? ' is' : ' are') + ' still on.', tag: 'lights-late', url: '/' });
  }

  hubspace() {
    const hs = this.ctx.hs;
    if (!hs || !hs.configured) return;
    if (hs.lastAuthFail) {
      this.notify('hubspace-auth:' + this.day(), { title: 'Hubspace login failed', body: 'Hubspace rejected the login. Check the username and password in Railway.', tag: 'hubspace', url: '/' });
    } else if (hs.pending) {
      this.notify('hubspace-otp:' + this.day(), { title: 'Hubspace needs a login code', body: 'Open the Lights tab and enter the code Hubspace emailed you.', tag: 'hubspace', url: '/' });
    } else {
      const since = this.ctx.live && this.ctx.live.hubspaceDownSince;
      if (since && Date.now() - since >= 10 * 60 * 1000) {
        this.notify('hubspace-down:' + since, { title: 'Can\u2019t reach Hubspace', body: 'Your lights have not answered for ' + Math.round((Date.now() - since) / 60000) + ' minutes.', tag: 'hubspace', url: '/' });
      }
    }
  }

  errors() {
    const now = Date.now();
    const n = this.ctx.metrics.snapshot().errors;
    if (this.errLog.length && n < this.errLog[this.errLog.length - 1][1]) this.errLog = []; // the day rolled over and the count restarted
    this.errLog.push([now, n]);
    this.errLog = this.errLog.filter((x) => now - x[0] <= 10 * 60 * 1000);
    const delta = n - this.errLog[0][1];
    if (delta < 5) return;
    this.notify('errors:' + Math.floor(now / 3600000), { title: 'Server errors', body: delta + ' errors in the last 10 minutes. Check the Stats tab.', tag: 'errors', url: '/' });
  }

  cars() {
    const cars = this.ctx.cars;
    if (!cars) return;
    const DAY = 86400000, now = Date.now();
    const LIMIT = { bought: 7, repairing: 14, listed: 30 };
    const TEXT = {
      bought: (c, d) => c.name + ' was bought ' + d + ' days ago and is still not in repair or listed.',
      repairing: (c, d) => c.name + ' has been in repair for ' + d + ' days.',
      listed: (c, d) => c.name + ' has been listed for ' + d + ' days with no sale. Time to lower the price?',
    };
    let sent = 0;
    cars.list().forEach((c) => {
      const lim = LIMIT[c.stage];
      if (!lim || sent >= 3 || !c.stageAt || now - c.stageAt < lim * DAY) return;
      const days = Math.floor((now - c.stageAt) / DAY);
      sent++;
      this.notify('car:' + c.id + ':' + c.stage + ':' + c.stageAt, { title: 'BajaMotors: ' + c.name, body: TEXT[c.stage](c, days), tag: 'car-' + c.id, url: '/' });
    });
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
