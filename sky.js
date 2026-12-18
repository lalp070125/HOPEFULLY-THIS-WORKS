'use strict';
/*
 * Sky: planes overhead, the next SpaceX launches, and International Space Station passes.
 * All free sources with no key, fetched on the server and cached:
 *   - Planes: adsb.lol (ADS-B, readsb format), airplanes.live as a backup; routes from adsbdb.com by callsign.
 *   - Launches: The Space Devs Launch Library 2 (15 calls an hour without a key), cached 1 hour (Luis asked:
 *     fewer calls), or 20 minutes while the next launch is under 2 hours away so a delay or scrub shows soon.
 *   - ISS: its orbit (TLE) from CelesTrak, every 6 hours. Passes are worked out here with a J2 orbit model,
 *     good to a few seconds for a day or two. The live position from wheretheiss.at is used as a check.
 * Each source fails on its own and keeps its last good answer.
 */
const https = require('https');
const http = require('http');

function request(url, opts) {
  opts = opts || {};
  return new Promise((resolve, reject) => {
    const mod = url.startsWith('http:') ? http : https;
    const req = mod.request(url, { method: opts.method || 'GET', timeout: opts.ms || 12000,
      headers: Object.assign({ 'User-Agent': 'personal-dashboard/1.0', Accept: opts.text ? 'text/plain' : 'application/json' }, opts.headers || {}) }, (res) => {
      const chunks = [];
      let size = 0;
      res.on('data', (c) => { size += c.length; if (size > 4e6) req.destroy(new Error('Response too large')); else chunks.push(c); });
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        if (res.statusCode === 204) return resolve(null);
        if (res.statusCode < 200 || res.statusCode >= 300) { const e = new Error('HTTP ' + res.statusCode); e.status = res.statusCode; e.headers = res.headers; e.body = buf.toString('utf8').slice(0, 400); return reject(e); }
        if (opts.raw) return resolve(buf);
        const s = buf.toString('utf8');
        if (opts.text) return resolve(s);
        try { resolve(JSON.parse(s)); } catch (e) { reject(new Error('Bad JSON')); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('Timed out')));
    req.on('error', reject);
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

const num = (v) => { const n = typeof v === 'string' ? parseFloat(v) : v; return typeof n === 'number' && isFinite(n) ? n : null; };
const RAD = Math.PI / 180;

/* Great-circle distance (nautical miles) and initial bearing (degrees true) from a to b. */
function distBearing(lat1, lon1, lat2, lon2) {
  const p1 = lat1 * RAD, p2 = lat2 * RAD, dl = (lon2 - lon1) * RAD;
  const h = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  const nm = 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(h)));
  const y = Math.sin(dl) * Math.cos(p2), x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return { nm, brg: (Math.atan2(y, x) / RAD + 360) % 360 };
}

/* ---------------- Planes overhead ---------------- */
const PLANES_URLS = (process.env.PLANES_URL || 'https://api.adsb.lol/v2/point,https://api.airplanes.live/v2/point').split(',');
const ROUTES_URL = process.env.ROUTES_URL || 'https://api.adsbdb.com/v0/callsign';

class Planes {
  constructor(opts) {
    this.lat = opts.lat; this.lon = opts.lon;
    this.radiusNm = opts.radiusNm || 30;
    this.cache = null; this.busy = null;
    this.routes = new Map(); // callsign -> { at, route|null }
    this.ttl = opts.ttl || 15000;
  }

  async _fetch() {
    let last;
    for (const base of PLANES_URLS) {
      try {
        const j = await request(base.replace(/\/$/, '') + '/' + this.lat.toFixed(4) + '/' + this.lon.toFixed(4) + '/' + this.radiusNm, { ms: 10000 });
        if (j && Array.isArray(j.ac)) return { list: j.ac, source: base.replace(/^https?:\/\/(api\.)?/, '').split('/')[0] };
        last = new Error('No aircraft list');
      } catch (e) { last = e; }
    }
    throw last || new Error('No source');
  }

  async _route(callsign) {
    const hit = this.routes.get(callsign);
    if (hit && Date.now() - hit.at < 6 * 3600e3) return hit.route;
    let route = null;
    try {
      const j = await request(ROUTES_URL.replace(/\/$/, '') + '/' + encodeURIComponent(callsign), { ms: 6000 });
      const fr = j && j.response && typeof j.response === 'object' ? j.response.flightroute : null;
      if (fr && fr.origin && fr.destination) {
        const ap = (a) => ({ code: a.iata_code || a.icao_code || '', icao: a.icao_code || '', city: a.municipality || a.name || '', name: a.name || '' });
        route = { from: ap(fr.origin), to: ap(fr.destination), airline: fr.airline ? fr.airline.name || null : null, flight: fr.callsign_iata || null };
      }
    } catch (e) {
      if (!(e && e.status === 404)) { if (hit) return hit.route; return null; } // try again next time, unless it is really unknown
    }
    this.routes.set(callsign, { at: Date.now(), route });
    if (this.routes.size > 800) this.routes.delete(this.routes.keys().next().value);
    return route;
  }

  async _load() {
    const { list, source } = await this._fetch();
    const now = Date.now();
    const planes = list.filter((a) => num(a.lat) != null && num(a.lon) != null && (a.seen_pos == null || a.seen_pos < 60)).map((a) => {
      const db = distBearing(this.lat, this.lon, a.lat, a.lon);
      const ground = a.alt_baro === 'ground';
      return {
        hex: a.hex, callsign: (a.flight || '').trim() || null, reg: a.r || null, type: a.t || null, desc: a.desc || null,
        altFt: ground ? 0 : num(a.alt_baro) != null ? num(a.alt_baro) : num(a.alt_geom), ground,
        kt: num(a.gs), track: num(a.track), vs: num(a.baro_rate) != null ? num(a.baro_rate) : num(a.geom_rate),
        lat: a.lat, lon: a.lon, nm: Math.round(db.nm * 10) / 10, brg: Math.round(db.brg), squawk: a.squawk || null,
        military: !!(a.dbFlags & 1), emergency: a.emergency && a.emergency !== 'none' ? a.emergency : null,
      };
    }).sort((x, y) => x.nm - y.nm);
    // Routes for the nearest flights with an airline-style callsign (a few new lookups per refresh)
    let lookups = 0;
    for (const p of planes.slice(0, 20)) {
      if (!p.callsign || !/^[A-Z]{3}\d/.test(p.callsign)) continue;
      const known = this.routes.get(p.callsign);
      if (!known && lookups >= 6) continue;
      if (!known) lookups++;
      p.route = await this._route(p.callsign);
    }
    return { at: now, source, center: { lat: this.lat, lon: this.lon }, radiusNm: this.radiusNm, planes };
  }

  async get() {
    if (this.cache && Date.now() - this.cache.at < this.ttl) return this.cache.data;
    if (!this.busy) {
      this.busy = this._load().then((d) => { this.cache = { at: Date.now(), data: d }; return d; })
        .catch((e) => {
          if (this.cache) return Object.assign({}, this.cache.data, { stale: true, error: e.message });
          return { at: Date.now(), planes: [], error: e.message, center: { lat: this.lat, lon: this.lon }, radiusNm: this.radiusNm };
        })
        .finally(() => { this.busy = null; });
    }
    return this.busy;
  }
}

/* ---------------- Launches (SpaceX) ---------------- */
const LAUNCH_URL = process.env.LAUNCH_URL || 'https://ll.thespacedevs.com/2.2.0/launch/upcoming/?limit=12&lsp__id=121&mode=detailed';
const LAUNCH_TTL = 60 * 60e3, LAUNCH_TTL_NEAR = 20 * 60e3, LAUNCH_NEAR = 2 * 3600e3;

class Launches {
  constructor() { this.cache = null; this.busy = null; this.lastTry = 0; }

  async _load() {
    const j = await request(LAUNCH_URL, { ms: 15000 });
    const now = Date.now();
    const list = (j && Array.isArray(j.results) ? j.results : []).map((l) => {
      const st = l.status || {};
      const rocket = l.rocket && l.rocket.configuration ? l.rocket.configuration : {};
      const m = l.mission || {};
      const pad = l.pad || {};
      const vid = Array.isArray(l.vidURLs) && l.vidURLs.length ? (l.vidURLs.slice().sort((a, b) => (a.priority || 0) - (b.priority || 0))[0].url || null) : null;
      return {
        id: l.id, name: l.name || '', net: Date.parse(l.net) || null, windowStart: Date.parse(l.window_start) || null, windowEnd: Date.parse(l.window_end) || null,
        status: st.abbrev || st.name || 'TBD', statusName: st.name || '', provider: l.launch_service_provider ? l.launch_service_provider.name : '',
        rocket: rocket.name || rocket.full_name || '', mission: m.name || '', missionType: m.type || '', orbit: m.orbit ? m.orbit.abbrev || m.orbit.name : '',
        about: m.description || '', pad: pad.name || '', site: pad.location ? pad.location.name : '', webcast: vid, webcastLive: !!l.webcast_live, image: l.image || null,
      };
    }).filter((l) => l.net && /spacex/i.test(l.provider + ' ' + l.name + ' ' + l.rocket) && l.net > now - 3 * 3600e3)
      .sort((a, b) => a.net - b.net);
    return { at: now, launches: list };
  }

  /* How long a fetched list counts as fresh: 1 hour, or 20 minutes in the 2 hours before a launch */
  ttl() {
    const n = this.next();
    return n && n.net - Date.now() < LAUNCH_NEAR ? LAUNCH_TTL_NEAR : LAUNCH_TTL;
  }

  async get(force) {
    const fresh = this.cache && Date.now() - this.cache.at < this.ttl();
    if (fresh && !force) return this.cache.data;
    if (Date.now() - this.lastTry < 4 * 60e3 && this.cache) return this.cache.data; // stay well under the 15 an hour limit
    if (!this.busy) {
      this.lastTry = Date.now();
      this.busy = this._load().then((d) => { this.cache = { at: Date.now(), data: d }; return d; })
        .catch((e) => (this.cache ? Object.assign({}, this.cache.data, { stale: true, error: e.message }) : { at: Date.now(), launches: [], error: e.message }))
        .finally(() => { this.busy = null; });
    }
    return this.busy;
  }

  /* The next launch that has not lifted off yet (or did so in the last few minutes) */
  next() {
    const l = this.cache && this.cache.data.launches;
    if (!l) return null;
    const now = Date.now();
    return l.find((x) => x.net > now - 10 * 60e3) || null;
  }
}

/* ---------------- ISS: orbit from a TLE, passes over home ---------------- */
const MU = 398600.4418, RE = 6378.137, J2 = 1.08262668e-3, E2 = 0.00669437999;
const TLE_URLS = (process.env.TLE_URL || 'https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=TLE,https://tle.ivanstanojevic.me/api/tle/25544').split(',');
const ISS_LIVE_URL = process.env.ISS_LIVE_URL || 'https://api.wheretheiss.at/v1/satellites/25544';

function parseTle(l1, l2) {
  if (!/^1 /.test(l1) || !/^2 /.test(l2)) throw new Error('Not a TLE');
  const yy = parseInt(l1.slice(18, 20), 10), doy = parseFloat(l1.slice(20, 32));
  const year = yy < 57 ? 2000 + yy : 1900 + yy;
  return {
    line1: l1, line2: l2,
    epoch: Date.UTC(year, 0, 1) + (doy - 1) * 86400e3,
    ndot2: parseFloat(l1.slice(33, 43)) || 0, // first derivative of mean motion / 2, rev/day^2
    inc: parseFloat(l2.slice(8, 16)) * RAD, raan: parseFloat(l2.slice(17, 25)) * RAD,
    ecc: parseFloat('0.' + l2.slice(26, 33).trim()), argp: parseFloat(l2.slice(34, 42)) * RAD,
    ma: parseFloat(l2.slice(43, 51)) * RAD, n: parseFloat(l2.slice(52, 63)), // rev/day
  };
}
function gmst(ms) { const jd = ms / 86400e3 + 2440587.5; return ((280.46061837 + 360.98564736629 * (jd - 2451545.0)) % 360) * RAD; }

/* Position in Earth-fixed coordinates (km) at time ms: two-body orbit with J2 drift of the node and perigee, and drag from ndot. */
function propagate(t, ms) {
  const dt = (ms - t.epoch) / 1000;
  const n0 = t.n * 2 * Math.PI / 86400, nd2 = t.ndot2 * 2 * Math.PI / 86400 / 86400;
  const nt = n0 + 2 * nd2 * dt;
  const a = Math.cbrt(MU / (nt * nt)), a0 = Math.cbrt(MU / (n0 * n0));
  const e = t.ecc, p = a0 * (1 - e * e), k = 1.5 * J2 * (RE / p) ** 2 * n0;
  const ci = Math.cos(t.inc), si = Math.sin(t.inc);
  const raan = t.raan - k * ci * dt;
  const argp = t.argp + k * (2 - 2.5 * si * si) * dt;
  const M = t.ma + n0 * dt + nd2 * dt * dt;
  let E = M;
  for (let i = 0; i < 12; i++) { const d = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E)); E -= d; if (Math.abs(d) < 1e-12) break; }
  const nu = 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2), Math.sqrt(1 - e) * Math.cos(E / 2));
  const r = a * (1 - e * Math.cos(E)), u = argp + nu;
  const cO = Math.cos(raan), sO = Math.sin(raan), cu = Math.cos(u), su = Math.sin(u);
  const x = r * (cO * cu - sO * su * ci), y = r * (sO * cu + cO * su * ci), z = r * su * si;
  const g = gmst(ms), cg = Math.cos(g), sg = Math.sin(g);
  return { eci: [x, y, z], ecef: [x * cg + y * sg, -x * sg + y * cg, z], r };
}
function subPoint(ecef) {
  const [x, y, z] = ecef, rr = Math.hypot(x, y);
  // geodetic latitude by iteration
  let lat = Math.atan2(z, rr * (1 - E2));
  for (let i = 0; i < 5; i++) { const N = RE / Math.sqrt(1 - E2 * Math.sin(lat) ** 2); lat = Math.atan2(z + N * E2 * Math.sin(lat), rr); }
  const N = RE / Math.sqrt(1 - E2 * Math.sin(lat) ** 2);
  return { lat: lat / RAD, lon: Math.atan2(y, x) / RAD, altKm: rr / Math.cos(lat) - N };
}
function observer(lat, lon, hKm) {
  const p = lat * RAD, l = lon * RAD, N = RE / Math.sqrt(1 - E2 * Math.sin(p) ** 2);
  return { p, l, xyz: [(N + hKm) * Math.cos(p) * Math.cos(l), (N + hKm) * Math.cos(p) * Math.sin(l), (N * (1 - E2) + hKm) * Math.sin(p)] };
}
function lookAngles(obs, ecef) {
  const dx = ecef[0] - obs.xyz[0], dy = ecef[1] - obs.xyz[1], dz = ecef[2] - obs.xyz[2];
  const sp = Math.sin(obs.p), cp = Math.cos(obs.p), sl = Math.sin(obs.l), cl = Math.cos(obs.l);
  const E = -sl * dx + cl * dy, N = -sp * cl * dx - sp * sl * dy + cp * dz, U = cp * cl * dx + cp * sl * dy + sp * dz;
  return { el: Math.atan2(U, Math.hypot(E, N)) / RAD, az: (Math.atan2(E, N) / RAD + 360) % 360, km: Math.hypot(dx, dy, dz) };
}
/* Unit vector to the Sun in the same inertial frame (low precision, plenty for day/night) */
function sunEci(ms) {
  const n = ms / 86400e3 + 2440587.5 - 2451545.0;
  const L = (280.460 + 0.9856474 * n) * RAD, g = (357.528 + 0.9856003 * n) * RAD;
  const lam = L + (1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD, eps = (23.439 - 0.0000004 * n) * RAD;
  return [Math.cos(lam), Math.cos(eps) * Math.sin(lam), Math.sin(eps) * Math.sin(lam)];
}
function sunElevation(obs, ms) {
  const s = sunEci(ms), g = gmst(ms), cg = Math.cos(g), sg = Math.sin(g);
  const x = s[0] * cg + s[1] * sg, y = -s[0] * sg + s[1] * cg, z = s[2];
  const sp = Math.sin(obs.p), cp = Math.cos(obs.p), sl = Math.sin(obs.l), cl = Math.cos(obs.l);
  const E = -sl * x + cl * y, N = -sp * cl * x - sp * sl * y + cp * z, U = cp * cl * x + cp * sl * y + sp * z;
  return Math.atan2(U, Math.hypot(E, N)) / RAD;
}
function sunlit(eci, ms) {
  const s = sunEci(ms), d = eci[0] * s[0] + eci[1] * s[1] + eci[2] * s[2];
  if (d > 0) return true;
  return Math.hypot(eci[0] - d * s[0], eci[1] - d * s[1], eci[2] - d * s[2]) > RE;
}

/* Passes above minEl degrees between from and to (ms). Visible = the station is sunlit while the sky at home is dark. */
function findPasses(tle, obs, from, to, minEl) {
  const out = [];
  let cur = null;
  const step = 20e3;
  for (let t = from; t <= to; t += step) {
    const pos = propagate(tle, t), la = lookAngles(obs, pos.ecef);
    if (la.el >= minEl) {
      if (!cur) {
        // refine the start to the second
        let lo = t - step, hi = t;
        for (let i = 0; i < 12; i++) { const mid = (lo + hi) / 2; if (lookAngles(obs, propagate(tle, mid).ecef).el >= minEl) hi = mid; else lo = mid; }
        cur = { start: Math.round(hi), startAz: lookAngles(obs, propagate(tle, hi).ecef).az, maxEl: -90, visible: false };
      }
      if (la.el > cur.maxEl) { cur.maxEl = la.el; cur.max = t; cur.maxAz = la.az; }
      if (!cur.visible && sunlit(pos.eci, t) && sunElevation(obs, t) < -6) cur.visible = true;
    } else if (cur) {
      let lo = t - step, hi = t;
      for (let i = 0; i < 12; i++) { const mid = (lo + hi) / 2; if (lookAngles(obs, propagate(tle, mid).ecef).el >= minEl) lo = mid; else hi = mid; }
      cur.end = Math.round(lo); cur.endAz = lookAngles(obs, propagate(tle, lo).ecef).az;
      cur.maxEl = Math.round(cur.maxEl); cur.startAz = Math.round(cur.startAz); cur.endAz = Math.round(cur.endAz); cur.maxAz = Math.round(cur.maxAz);
      if (!cur.visible) cur.why = sunElevation(obs, cur.max) >= -6 ? 'daylight' : 'shadow'; // why it cannot be seen
      out.push(cur);
      cur = null;
    }
  }
  return out;
}

class Iss {
  constructor(opts) {
    this.lat = opts.lat; this.lon = opts.lon;
    this.obs = observer(opts.lat, opts.lon, (opts.elevM || 20) / 1000);
    this.minEl = opts.minEl || 10;
    this.tle = null; this.tleAt = 0; this.tleBusy = null; this.tleError = null;
    this.passes = null; this.passesAt = 0;
    this.live = null; this.liveAt = 0;
  }

  async _loadTle() {
    let last;
    for (const url of TLE_URLS) {
      try {
        const txt = String(await request(url, { text: true, ms: 12000, headers: { Accept: 'text/plain, application/json' } }));
        if (/^\s*\{/.test(txt)) { // a JSON answer with line1 and line2
          const j = JSON.parse(txt);
          if (j && j.line1 && j.line2) return parseTle(j.line1, j.line2);
        } else {
          const lines = txt.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
          const i = lines.findIndex((x) => /^1 /.test(x));
          if (i >= 0 && lines[i + 1]) return parseTle(lines[i], lines[i + 1]);
        }
        last = new Error('No TLE in answer');
      } catch (e) { last = e; }
    }
    throw last || new Error('No TLE source');
  }

  async _ensureTle() {
    if (this.tle && Date.now() - this.tleAt < 6 * 3600e3) return this.tle;
    if (!this.tle && Date.now() < (this.tleRetry || 0)) return null; // the source failed a moment ago
    if (!this.tleBusy) {
      this.tleBusy = this._loadTle().then((t) => { this.tle = t; this.tleAt = Date.now(); this.tleError = null; this.passes = null; return t; })
        .catch((e) => { this.tleError = e.message; this.tleAt = this.tle ? Date.now() - 5 * 3600e3 : 0; this.tleRetry = Date.now() + 2 * 60e3; return this.tle; }) // retry in an hour (2 min if we have none)
        .finally(() => { this.tleBusy = null; });
    }
    return this.tleBusy;
  }

  /* Where it is right now, from the orbit model */
  now(ms) {
    if (!this.tle) return null;
    ms = ms || Date.now();
    const pos = propagate(this.tle, ms), sp = subPoint(pos.ecef), la = lookAngles(this.obs, pos.ecef);
    const v = Math.sqrt(MU * (2 / pos.r - 1 / Math.cbrt(MU / (this.tle.n * 2 * Math.PI / 86400) ** 2)));
    return { at: ms, lat: sp.lat, lon: sp.lon, altKm: sp.altKm, kmh: v * 3600, el: la.el, az: la.az, km: la.km, sunlit: sunlit(pos.eci, ms) };
  }

  /* Its path over the ground, 45 minutes back to 50 ahead: [lat, lon] each minute */
  track() {
    if (!this.tle) return [];
    const now = Date.now(), out = [];
    for (let k = -45; k <= 50; k++) {
      const sp = subPoint(propagate(this.tle, now + k * 60e3).ecef);
      out.push([Math.round(sp.lat * 100) / 100, Math.round(sp.lon * 100) / 100]);
    }
    return out;
  }

  upcoming() {
    if (!this.tle) return [];
    const now = Date.now();
    if (!this.passes || now - this.passesAt > 15 * 60e3) {
      this.passes = findPasses(this.tle, this.obs, now - 15 * 60e3, now + 3 * 86400e3, this.minEl);
      this.passesAt = now;
    }
    return this.passes.filter((p) => p.end > now);
  }

  /* The live position from wheretheiss.at, every 5 minutes, to check the model (and show if the model is off) */
  async _checkLive() {
    if (Date.now() - this.liveAt < 5 * 60e3) return;
    this.liveAt = Date.now();
    try {
      const j = await request(ISS_LIVE_URL, { ms: 8000 });
      if (j && num(j.latitude) != null) {
        const ms = num(j.timestamp) ? j.timestamp * 1000 : Date.now();
        const m = this.now(ms);
        const err = m ? distBearing(j.latitude, j.longitude, m.lat, m.lon).nm * 1.852 : null;
        this.live = { at: ms, lat: j.latitude, lon: j.longitude, altKm: num(j.altitude), errKm: err != null ? Math.round(err) : null };
      }
    } catch (e) { /* the check is optional */ }
  }

  async get() {
    await this._ensureTle();
    this._checkLive().catch(() => {});
    const passes = this.upcoming();
    const now = this.now();
    return {
      at: Date.now(), home: { lat: this.lat, lon: this.lon }, minEl: this.minEl, now, overhead: !!(now && now.el >= this.minEl),
      passes: passes.slice(0, 12), track: this.track(), tleEpoch: this.tle ? this.tle.epoch : null, error: this.tle ? null : this.tleError || 'Loading the orbit…', check: this.live,
    };
  }
}

module.exports = { Planes, Launches, Iss, request, distBearing, parseTle, propagate, subPoint, observer, lookAngles, findPasses, sunElevation, sunlit, gmst };
