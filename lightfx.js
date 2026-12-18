'use strict';
/*
 * Light modes: things that change the lights by themselves. Each has a switch, saved in fx.json.
 *   Alerts (short, then the lights go back exactly as they were):
 *     launch: glow orange at a SpaceX liftoff (2 minutes)
 *     iss:    turn blue while the Space Station crosses the sky on a visible pass
 *   Color modes (while switched on, and only when a light is already on; they never switch a light on):
 *     music:   the color of the album cover of the song playing on Spotify
 *     weather: the flight category at the home airport (VFR green, MVFR blue, IFR red, LIFR magenta)
 *   Music wins over weather while a song plays. Turning the color modes off puts the light's own color back.
 * Quiet hours (11 PM to 7 AM, Pacific) hold the alerts so nothing lights up at night.
 */
const fs = require('fs');
const path = require('path');

const CAT_COLORS = { VFR: { r: 0, g: 255, b: 70 }, MVFR: { r: 0, g: 110, b: 255 }, IFR: { r: 255, g: 20, b: 0 }, LIFR: { r: 255, g: 0, b: 200 } };
const LAUNCH = { color: { r: 255, g: 90, b: 0 }, ms: 2 * 60e3 };
const ISS_BLUE = { r: 0, g: 80, b: 255 };
const DEFAULTS = { launch: true, iss: true, weather: false, music: false, quiet: true };

class LightFx {
  constructor(opts) {
    this.file = opts.file;
    this.hs = opts.hs;
    this.tz = opts.tz || 'America/Tijuana';
    this.weather = opts.weather; this.launches = opts.launches; this.iss = opts.iss; this.spotify = opts.spotify;
    this.log = opts.log || (() => {});
    this.now = opts.now || (() => Date.now());
    this.busy = false; this.timer = null;
    this.reload();
  }

  reload() {
    let d = {};
    try { d = JSON.parse(fs.readFileSync(this.file, 'utf8')) || {}; } catch (e) {}
    this.settings = Object.assign({}, DEFAULTS, d.settings || {});
    this.alert = d.alert || null; // { kind, until, snapshot }
    this.base = d.base || null; // the lights' own colors before a color mode took over
    this.applied = d.applied || null; // { key, label, color }
    this.done = d.done || {}; // { launch: 'id@net', iss: start }
    this.lastError = null;
  }

  save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify({ settings: this.settings, alert: this.alert, base: this.base, applied: this.applied, done: this.done }), { mode: 0o600 });
    } catch (e) { console.error('Could not save light modes:', e.message); }
  }

  quietNow() {
    if (!this.settings.quiet) return false;
    const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: this.tz, hour: 'numeric', hourCycle: 'h23' }).format(new Date(this.now())));
    return h >= 23 || h < 7;
  }

  async _lights() {
    if (!this.hs.configured) return [];
    return (await this.hs.lights(false)).filter((l) => l.available);
  }
  _snap(list) {
    const s = {};
    list.forEach((l) => { s[l.id] = { on: !!l.on, brightness: l.brightness, mode: l.mode, temp: l.temp, color: l.color, canColor: l.canColor, canTemp: l.canTemp }; });
    return s;
  }
  async _restore(snap, colorOnly) {
    const list = await this._lights();
    for (const l of list) {
      const s = snap && snap[l.id];
      if (!s) continue;
      if (colorOnly) {
        if (!l.on) continue;
        if (s.mode === 'color' && s.color && l.canColor) await this.hs.setLight(l.id, { color: s.color });
        else if (s.temp && l.canTemp) await this.hs.setLight(l.id, { temperature: s.temp });
        continue;
      }
      if (!s.on) { await this.hs.setLight(l.id, { on: false }); continue; }
      const p = { on: true };
      if (typeof s.brightness === 'number') p.brightness = s.brightness;
      if (s.mode === 'color' && s.color && l.canColor) p.color = s.color;
      else if (s.temp && l.canTemp) p.temperature = s.temp;
      await this.hs.setLight(l.id, p);
    }
  }

  /* A short alert: remember every light, change them, and put them back after ms. */
  async flash(kind, color, ms, opts) {
    opts = opts || {};
    if (!opts.force && this.quietNow()) { this.log(kind + ' alert held (quiet hours)'); return { held: 'quiet' }; }
    const list = await this._lights();
    if (!list.length) return { held: 'no lights' };
    const snapshot = this.alert ? this.alert.snapshot : this._snap(list); // a second alert keeps the first snapshot
    this.alert = { kind, label: opts.label || kind, until: this.now() + ms, snapshot };
    this.save();
    for (const l of list) {
      const p = { on: true, brightness: 100 };
      if (l.canColor) p.color = color; else if (l.canTemp) p.temperature = 6500;
      await this.hs.setLight(l.id, p);
    }
    this.log(kind + ' alert: ' + (opts.label || ''));
    return { ok: true, until: this.alert.until };
  }

  async _endAlert() {
    const a = this.alert;
    this.alert = null;
    this.applied = null; // the color modes apply again on the next tick
    this.save();
    await this._restore(a.snapshot);
  }

  _weatherColor(w) {
    const list = (w && w.aviation) || [];
    const a = list.find((x) => !x.missing && !x.old) || list.find((x) => !x.missing);
    if (!a || !CAT_COLORS[a.cat]) return null;
    return { key: 'wx:' + a.id + ':' + a.cat, label: a.id + ' ' + a.cat, color: CAT_COLORS[a.cat], source: 'weather' };
  }

  async _wanted() {
    if (this.settings.music && this.spotify && this.spotify.connected()) {
      const np = await this.spotify.nowPlaying().catch(() => null);
      if (np && np.playing && np.color) {
        this.lastMusic = { at: this.now(), want: { key: 'music:' + np.id + ':' + np.color.r + ',' + np.color.g + ',' + np.color.b, label: np.title + ' \u00b7 ' + np.artist, color: np.color, source: 'music' } };
        return this.lastMusic.want;
      }
      // a short pause or the gap between songs keeps the last color for a minute
      if (this.lastMusic && this.now() - this.lastMusic.at < 60e3) return this.lastMusic.want;
    }
    if (this.settings.weather && this.weather) {
      const w = await this.weather.get(false).catch(() => null);
      return this._weatherColor(w);
    }
    return null;
  }

  async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      const now = this.now();
      // 1. An alert that is over: put the lights back
      if (this.alert && now >= this.alert.until) await this._endAlert();

      // 2. SpaceX liftoff: glow at T-0 if the launch was still "Go" at the last check
      if (this.launches && this.settings.launch) {
        await this.launches.get(false).catch(() => {}); // cached 1 hour (20 minutes near a launch)
        const n = this.launches.next();
        if (n && n.net - now < 6 * 60e3 && n.net - now > -60e3) this.launches.get(true).catch(() => {}); // fresh status near T-0
        const tag = n ? n.id + '@' + n.net : null;
        if (n && now >= n.net && now - n.net < 90e3 && /^(go|in flight|success)$/i.test(n.status) && this.done.launch !== tag) {
          this.done.launch = tag; this.save();
          await this.flash('launch', LAUNCH.color, LAUNCH.ms, { label: n.name });
        }
      }

      // 3. ISS: blue while it crosses on a visible pass
      if (this.iss && this.settings.iss) {
        await this.iss._ensureTle().catch(() => {});
        const p = this.iss.upcoming().find((x) => x.visible && now >= x.start && now < x.end);
        if (p && this.done.iss !== p.start) {
          this.done.iss = p.start; this.save();
          await this.flash('iss', ISS_BLUE, Math.min(p.end - now + 5e3, 12 * 60e3), { label: 'ISS pass, max ' + p.maxEl + '°' });
        }
      }

      // 4. Color modes (not during an alert)
      if (!this.alert) {
        const want = await this._wanted();
        const list = want ? await this._lights() : [];
        if (want && list.length) {
          const same = this.applied && this.applied.key === want.key;
          const had = same ? (this.applied.ids || []) : [];
          // lights that are on and do not have this color yet (a light turned on later gets it too)
          const todo = list.filter((l) => l.on && l.canColor && had.indexOf(l.id) < 0);
          if (!same || todo.length) {
            if (!this.base) this.base = this._snap(list);
            list.forEach((l) => { if (!this.base[l.id]) this.base[l.id] = this._snap([l])[l.id]; });
            for (const l of todo) await this.hs.setLight(l.id, { color: want.color });
            this.applied = Object.assign({}, want, { ids: list.filter((l) => l.on && l.canColor).map((l) => l.id) });
            this.save();
          } else {
            const ids = list.filter((l) => l.on && l.canColor).map((l) => l.id); // a light switched off gets the color again when it comes back on
            if (ids.join() !== had.join()) { this.applied.ids = ids; this.save(); }
          }
        } else if (!want && this.applied) {
          const base = this.base;
          this.applied = null; this.base = null;
          this.save();
          if (base) await this._restore(base, true);
        }
      }
      this.lastError = null;
    } catch (e) {
      this.lastError = (e && (e.code || e.message)) || 'failed';
    } finally { this.busy = false; }
  }

  set(patch) {
    for (const k of Object.keys(DEFAULTS)) if (typeof patch[k] === 'boolean') this.settings[k] = patch[k];
    this.save();
    setTimeout(() => this.tick().catch(() => {}), 50);
    return this.status();
  }

  status() {
    return {
      settings: Object.assign({}, this.settings), quietNow: this.quietNow(),
      alert: this.alert ? { kind: this.alert.kind, label: this.alert.label, until: this.alert.until } : null,
      applied: this.applied ? { label: this.applied.label, color: this.applied.color, source: this.applied.source } : null,
      error: this.lastError,
    };
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => { this.tick().catch(() => {}); }, 15000);
    if (this.timer.unref) this.timer.unref();
  }
}

module.exports = { LightFx, CAT_COLORS };
