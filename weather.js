'use strict';
/*
 * Weather for the dashboard: Open-Meteo (forecast + air quality, no key) and NOAA Aviation Weather Center (METAR/TAF, no key).
 * Everything is fetched on the server and cached for 10 minutes, so the app makes one cheap request.
 * Each source fails on its own: if one is down, the rest of the page still shows.
 * Units are metric (C, km/h, hPa); the app converts for display. Aviation winds are knots, visibility statute miles.
 */
const https = require('https');
const http = require('http');

const CACHE_MS = 10 * 60 * 1000;
const OLD_MS = 3 * 60 * 60 * 1000; // a METAR older than this counts as out of date
const FORECAST = process.env.OPEN_METEO_URL || 'https://api.open-meteo.com/v1/forecast';
const AIR = process.env.OPEN_METEO_AQ_URL || 'https://air-quality-api.open-meteo.com/v1/air-quality';
const AVWX = process.env.AVWX_URL || 'https://aviationweather.gov/api/data';

function getJson(url, ms) {
  return new Promise((resolve, reject) => {
    const mod = url.startsWith('http:') ? http : https;
    const req = mod.get(url, { timeout: ms || 12000, headers: { 'User-Agent': 'personal-dashboard/1.0', Accept: 'application/json' } }, (res) => {
      let buf = '';
      res.on('data', (c) => { buf += c; if (buf.length > 3e6) req.destroy(new Error('Response too large')); });
      res.on('end', () => {
        if (res.statusCode === 204) return resolve([]); // no data for those stations
        if (res.statusCode !== 200) return reject(new Error('HTTP ' + res.statusCode));
        try { resolve(JSON.parse(buf)); } catch (e) { reject(new Error('Bad JSON')); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('Timed out')));
    req.on('error', reject);
  });
}

const num = (v) => { const n = typeof v === 'string' ? parseFloat(v) : v; return typeof n === 'number' && isFinite(n) ? n : null; };

/* Flight category from visibility (SM) and the lowest broken/overcast layer (ft), used only if NOAA did not send one. */
function category(visSm, clouds) {
  let ceil = null;
  (clouds || []).forEach((c) => { if ((c.cover === 'BKN' || c.cover === 'OVC' || c.cover === 'OVX') && c.baseFt != null) ceil = ceil == null ? c.baseFt : Math.min(ceil, c.baseFt); });
  const v = visSm == null ? 10 : visSm;
  if (v < 1 || (ceil != null && ceil < 500)) return 'LIFR';
  if (v < 3 || (ceil != null && ceil < 1000)) return 'IFR';
  if (v <= 5 || (ceil != null && ceil <= 3000)) return 'MVFR';
  return 'VFR';
}

/* Pressure altitude and density altitude (ft). altimHpa is the altimeter setting, elevM the field elevation. */
function altitudes(tempC, altimHpa, elevM) {
  if (tempC == null || altimHpa == null || elevM == null) return null;
  const elevFt = elevM * 3.28084;
  const pa = elevFt + (1013.25 - altimHpa) * 30;
  const isa = 15 - 1.98 * (elevFt / 1000);
  const da = pa + 120 * (tempC - isa);
  return { elevFt: Math.round(elevFt), pressureAltFt: Math.round(pa), densityAltFt: Math.round(da) };
}

/* Sunrise, sunset and civil twilight (sun 6 degrees below the horizon) for one calendar day, as ms timestamps.
   ymd is 'YYYY-MM-DD' (the local day); lat/lon in degrees, east positive. Standard sunrise equation, good to about a minute. */
function sunTimes(ymd, lat, lon) {
  const rad = Math.PI / 180;
  const noonUtc = Date.parse(ymd + 'T12:00:00Z');
  if (!isFinite(noonUtc) || lat == null || lon == null) return null;
  const n = Math.round(noonUtc / 86400000 + 2440587.5 - 2451545.0);
  const jStar = n - lon / 360;
  const M = (357.5291 + 0.98560028 * jStar) % 360;
  const C = 1.9148 * Math.sin(M * rad) + 0.02 * Math.sin(2 * M * rad) + 0.0003 * Math.sin(3 * M * rad);
  const lam = (M + C + 180 + 102.9372) % 360;
  const jTransit = 2451545.0 + jStar + 0.0053 * Math.sin(M * rad) - 0.0069 * Math.sin(2 * lam * rad);
  const sinD = Math.sin(lam * rad) * Math.sin(23.4397 * rad);
  const cosD = Math.cos(Math.asin(sinD));
  const toMs = (j) => Math.round((j - 2440587.5) * 86400000);
  const at = (h0) => {
    const cosW = (Math.sin(h0 * rad) - Math.sin(lat * rad) * sinD) / (Math.cos(lat * rad) * cosD);
    if (cosW < -1 || cosW > 1) return [null, null]; // sun never gets that high or low today
    const w = Math.acos(cosW) / rad;
    return [toMs(jTransit - w / 360), toMs(jTransit + w / 360)];
  };
  const [sunrise, sunset] = at(-0.833);
  const [civilDawn, civilDusk] = at(-6);
  return { date: ymd, sunrise, sunset, civilDawn, civilDusk, solarNoon: toMs(jTransit) };
}

function localDay(tz, at) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at || new Date());
  const g = (t) => p.find((x) => x.type === t).value;
  return g('year') + '-' + g('month') + '-' + g('day');
}

class Weather {
  constructor(opts) {
    this.lat = opts.lat;
    this.lon = opts.lon;
    this.name = opts.name;
    this.tz = opts.tz;
    this.stations = opts.stations;
    this.backups = (opts.backups || []).filter((x) => !opts.stations.includes(x)); // spare airports, shown only when a main one has no fresh report
    this.cache = null;
    this.busy = null;
  }

  async _forecast() {
    const q = new URLSearchParams({
      latitude: String(this.lat), longitude: String(this.lon), timezone: this.tz, forecast_days: '10',
      current: 'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,wind_gusts_10m,wind_direction_10m,is_day,uv_index',
      hourly: 'temperature_2m,apparent_temperature,precipitation_probability,weather_code,uv_index',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,precipitation_probability_max,uv_index_max,sunrise,sunset',
    });
    const j = await getJson(FORECAST + '?' + q);
    const c = j.current || {};
    const h = j.hourly || {};
    const d = j.daily || {};
    let start = 0;
    if (c.time && Array.isArray(h.time)) {
      const hour = String(c.time).slice(0, 13);
      const i = h.time.findIndex((t) => String(t).slice(0, 13) >= hour);
      start = i < 0 ? 0 : i;
    }
    const hourly = [];
    for (let i = start; i < Math.min((h.time || []).length, start + 24); i++) {
      hourly.push({ t: h.time[i], temp: num(h.temperature_2m[i]), feels: num(h.apparent_temperature[i]), rain: num(h.precipitation_probability[i]), code: num(h.weather_code[i]), uv: num(h.uv_index && h.uv_index[i]) });
    }
    const daily = (d.time || []).map((t, i) => ({
      date: t, code: num(d.weather_code[i]), max: num(d.temperature_2m_max[i]), min: num(d.temperature_2m_min[i]),
      feelsMax: num(d.apparent_temperature_max[i]), rain: num(d.precipitation_probability_max[i]), uvMax: num(d.uv_index_max[i]),
      sunrise: d.sunrise ? d.sunrise[i] : null, sunset: d.sunset ? d.sunset[i] : null,
    }));
    return {
      current: {
        time: c.time || null, temp: num(c.temperature_2m), feels: num(c.apparent_temperature), humidity: num(c.relative_humidity_2m),
        code: num(c.weather_code), windKmh: num(c.wind_speed_10m), gustKmh: num(c.wind_gusts_10m), windDir: num(c.wind_direction_10m),
        isDay: c.is_day === 1, uv: num(c.uv_index),
      },
      hourly, daily,
    };
  }

  async _air() {
    const q = new URLSearchParams({ latitude: String(this.lat), longitude: String(this.lon), timezone: this.tz, current: 'us_aqi,pm2_5,pm10' });
    const j = await getJson(AIR + '?' + q);
    const c = j.current || {};
    return { aqi: num(c.us_aqi), pm25: num(c.pm2_5), pm10: num(c.pm10) };
  }

  async _aviation() {
    const all = this.stations.concat(this.backups);
    const ids = all.join(',');
    const [metars, tafs] = await Promise.all([
      getJson(AVWX + '/metar?format=json&ids=' + encodeURIComponent(ids)),
      getJson(AVWX + '/taf?format=json&ids=' + encodeURIComponent(ids)).catch(() => []),
    ]);
    const tafBy = {};
    (Array.isArray(tafs) ? tafs : []).forEach((t) => { if (t && t.icaoId && t.rawTAF) tafBy[t.icaoId] = String(t.rawTAF); });
    const byId = {};
    (Array.isArray(metars) ? metars : []).forEach((m) => { if (m && m.icaoId && !byId[m.icaoId]) byId[m.icaoId] = m; }); // newest first
    const one = (id) => {
      const m = byId[id];
      if (!m) return { id, missing: true, taf: tafBy[id] || null };
      const clouds = (m.clouds || []).map((c) => ({ cover: c.cover, baseFt: num(c.base) }));
      const visSm = num(m.visib);
      const tempC = num(m.temp);
      const altim = num(m.altim);
      const obsTime = num(m.obsTime) ? num(m.obsTime) * 1000 : null;
      return {
        id, name: m.name || null, obsTime, old: obsTime != null && Date.now() - obsTime > OLD_MS, raw: m.rawOb || null, taf: tafBy[id] || null,
        cat: m.fltCat || category(visSm, clouds),
        tempC, dewC: num(m.dewp), windDir: num(m.wdir), windVar: String(m.wdir) === 'VRB', windKt: num(m.wspd), gustKt: num(m.wgst),
        visSm, altimHpa: altim, clouds, wx: m.wxString || null,
        alt: altitudes(tempC, altim, num(m.elev)),
      };
    };
    const main = this.stations.map(one);
    const needSpare = main.some((a) => a.missing || a.old);
    // Spares: only airports with a fresh report, and only returned when a main airport is missing or old.
    const spare = needSpare ? this.backups.map(one).filter((a) => !a.missing && !a.old) : [];
    return { main, spare };
  }

  async _load() {
    const out = { place: this.name, tz: this.tz, lat: this.lat, lon: this.lon, fetchedAt: Date.now(), errors: {} };
    const jobs = [['forecast', this._forecast()], ['air', this._air()], ['aviation', this._aviation()]];
    const res = await Promise.allSettled(jobs.map((j) => j[1]));
    res.forEach((r, i) => {
      const k = jobs[i][0];
      if (r.status === 'fulfilled') {
        if (k === 'forecast') Object.assign(out, r.value);
        else if (k === 'aviation') { out.aviation = r.value.main; out.aviationSpare = r.value.spare; }
        else out[k] = r.value;
      } else { out.errors[k] = r.reason && r.reason.message || 'failed'; }
    });
    return out;
  }

  /* Cached for 10 minutes; if a refresh fails entirely, the last good copy is served (marked stale). */
  async get(force) {
    const d = await this._get(force);
    return Object.assign({}, d, { sun: sunTimes(localDay(this.tz), this.lat, this.lon) });
  }

  async _get(force) {
    if (!force && this.cache && Date.now() - this.cache.at < CACHE_MS) return this.cache.data;
    if (!this.busy) {
      this.busy = this._load().then((d) => {
        const ok = d.current || d.aviation || d.air;
        if (ok || !this.cache) this.cache = { at: Date.now(), data: d };
        else this.cache.data = Object.assign({}, this.cache.data, { stale: true, errors: d.errors });
        return this.cache.data;
      }).finally(() => { this.busy = null; });
    }
    return this.busy;
  }
}

module.exports = { Weather, category, altitudes, sunTimes };
