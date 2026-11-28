'use strict';
/*
 * Orbital launches for the next 7 days, from Launch Library 2 (The Space Devs, no key, ~15 requests/hour).
 * Fetched at most once an hour and cached; if the source fails, the last good answer is kept.
 * The list answer has no pad coordinates and usually no orbit, so the pad comes from a table below and the
 * orbit is guessed from the orbit field, the mission name and the mission type. The result is a typical
 * path (where this kind of launch usually goes), not live rocket tracking.
 */
const https = require('https');

const URL_BASE = process.env.LAUNCHES_URL || 'https://ll.thespacedevs.com/2.2.0/launch/upcoming/';
const CACHE_MS = 60 * 60 * 1000;
const RETRY_MS = 5 * 60 * 1000;
const DAYS = 7;

// Pads: [text to look for in pad + location, lat, lng]. More specific entries first.
const PADS = [
  ['slc-40', 28.5619, -80.5773], ['space launch complex 40', 28.5619, -80.5773],
  ['39a', 28.6080, -80.6041], ['slc-41', 28.5833, -80.5830], ['space launch complex 41', 28.5833, -80.5830],
  ['slc-37', 28.5313, -80.5658], ['lc-36', 28.4719, -80.5385], ['launch complex 36', 28.4719, -80.5385],
  ['slc-6', 34.5811, -120.6264], ['slc-3e', 34.6394, -120.5822], ['slc-4e', 34.6321, -120.6108], ['complex 4e', 34.6321, -120.6108],
  ['vandenberg', 34.6321, -120.6108], ['cape canaveral', 28.5619, -80.5773], ['kennedy', 28.6080, -80.6041], ['florida', 28.5619, -80.5773],
  ['starbase', 25.9972, -97.1560], ['boca chica', 25.9972, -97.1560],
  ['wallops', 37.8402, -75.4881], ['mahia', -39.2609, 177.8649], ['kourou', 5.2322, -52.7690], ['guiana', 5.2322, -52.7690],
  ['baikonur', 45.9650, 63.3050], ['plesetsk', 62.9256, 40.5778], ['vostochny', 51.8844, 128.3339],
  ['jiuquan', 40.9605, 100.2983], ['xichang', 28.2465, 102.0267], ['taiyuan', 38.8491, 111.6081], ['wenchang', 19.6145, 110.9510],
  ['hainan', 19.6145, 110.9510], ['haiyang', 36.7000, 121.2000], ['sea launch', 36.7000, 121.2000],
  ['sriharikota', 13.7199, 80.2304], ['satish dhawan', 13.7199, 80.2304], ['tanegashima', 30.4009, 130.9754], ['uchinoura', 31.2511, 131.0790],
  ['kodiak', 57.4358, -152.3394], ['semnan', 35.2347, 53.9209], ['shahroud', 35.2347, 53.9209], ['sohae', 39.6600, 124.7050],
  ['naro', 34.4319, 127.5350], ['palmachim', 31.8845, 34.6905], ['esrange', 67.8935, 21.0651], ['andoya', 69.2942, 16.0211], ['andøya', 69.2942, 16.0211],
  ['alcantara', -2.3731, -44.3967], ['alcântara', -2.3731, -44.3967], ['koonibba', -31.0000, 133.5000], ['whalers way', -34.9000, 135.6000],
  ['saxavord', 60.8200, -0.8800], ['bowen', -20.0300, 148.7000],
];
const NOT_ORBITAL = /new shepard|sounding|suborbital|vsb-30|hypersonic|ballistic/i;

function getJson(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { timeout: 15000, headers: { 'User-Agent': 'personal-dashboard/1.0', Accept: 'application/json' } }, (res) => {
      let buf = '';
      res.on('data', (c) => { buf += c; if (buf.length > 3e6) req.destroy(new Error('Response too large')); });
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error('HTTP ' + res.statusCode));
        try { resolve(JSON.parse(buf)); } catch (e) { reject(new Error('Bad JSON')); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('Timed out')));
    req.on('error', reject);
  });
}

function findPad(l) {
  const text = (String(l.pad || '') + ' ' + String(l.location || '')).toLowerCase();
  for (const p of PADS) if (text.includes(p[0])) return { lat: p[1], lng: p[2] };
  return null;
}

/* Guess the orbit kind. API orbit field first (string or {name}), then the name and mission type. */
function orbitKind(l) {
  const o = l.orbit && typeof l.orbit === 'object' ? (l.orbit.name || l.orbit.abbrev || '') : String(l.orbit || '');
  const t = (o + ' ' + (l.name || '') + ' ' + (l.mission || '') + ' ' + (l.mission_type || '')).toLowerCase();
  if (/moon|lunar|mars|venus|jupiter|asteroid|heliocentric|deep space|interplanetary|trans-/.test(t)) return 'deep';
  if (/geostationary|geosynchronous|gto|geo\b|transfer orbit/.test(t)) return 'gto';
  if (/sun-synchronous|sso|polar|transporter|nrol|earth observation|earth science|rideshare/.test(t)) return 'sso';
  if (/crew|cargo|cygnus|cygnus|progress|soyuz ms|dragon|crs-|space station|iss\b|resupply|axiom|ax-|tianzhou|shenzhou|dream chaser|haven/.test(t)) return 'iss';
  return 'leo';
}

/* Where a typical launch of this kind ends up: [inclination in degrees, arc length in degrees along the ground track]. */
const KIND = { leo: [53, 50], iss: [51.6, 55], sso: [97.5, 60], gto: [28.5, 85], deep: [28.5, 110] };

/* End point: head out from the pad along the launch azimuth for the arc length. */
function endPoint(lat, lng, kind) {
  const inc = KIND[kind][0], dist = KIND[kind][1] * Math.PI / 180;
  const phi = lat * Math.PI / 180;
  let s = Math.cos(inc * Math.PI / 180) / Math.max(0.05, Math.cos(phi));
  s = Math.max(-1, Math.min(1, s));
  const beta = Math.asin(s);
  const south = inc > 90 || (lng < -110 && lat > 30 && lat < 36); // polar/retrograde, and Vandenberg, go south
  const az = south ? Math.PI - beta : beta;
  const lat2 = Math.asin(Math.sin(phi) * Math.cos(dist) + Math.cos(phi) * Math.sin(dist) * Math.cos(az));
  const lng2 = lng * Math.PI / 180 + Math.atan2(Math.sin(az) * Math.sin(dist) * Math.cos(phi), Math.cos(dist) - Math.sin(phi) * Math.sin(lat2));
  let lo = lng2 * 180 / Math.PI;
  while (lo > 180) lo -= 360;
  while (lo < -180) lo += 360;
  return { lat: Math.max(-58, Math.min(80, lat2 * 180 / Math.PI)), lng: lo };
}

/* Turn the raw API list into what the app draws. Pure function, so it can be tested without the network. */
function shape(results, now, days) {
  const end = now + (days || DAYS) * 86400000;
  const out = [];
  (results || []).forEach((l) => {
    if (!l || !l.net) return;
    const t = Date.parse(l.net);
    if (!isFinite(t) || t < now - 2 * 3600000 || t > end) return;
    if (NOT_ORBITAL.test((l.name || '') + ' ' + (l.mission_type || '') + ' ' + (l.rocket || ''))) return;
    const provider = String(l.lsp_name || (l.launch_service_provider && l.launch_service_provider.name) || '');
    const item = {
      id: String(l.id || l.name), name: String(l.name || '').replace(/^.*\|\s*/, '') || String(l.name || ''), rocket: String(l.name || '').split('|')[0].trim(),
      provider, spacex: /spacex/i.test(provider), net: new Date(t).toISOString(),
      status: l.status && (l.status.abbrev || l.status.name) || '', pad: String(l.pad || ''), location: String(l.location || ''),
    };
    const pad = findPad(l);
    if (pad) {
      const kind = orbitKind(l), to = endPoint(pad.lat, pad.lng, kind);
      Object.assign(item, { orbit: kind, from: [pad.lat, pad.lng], to: [to.lat, to.lng] });
    }
    out.push(item);
  });
  out.sort((a, b) => Date.parse(a.net) - Date.parse(b.net));
  return out;
}

class Launches {
  constructor() { this.data = null; this.at = 0; this.error = null; this.pending = null; }

  async get() {
    const age = Date.now() - this.at;
    if (this.data && age < (this.error ? RETRY_MS : CACHE_MS)) return this.payload();
    if (!this.pending) {
      this.pending = this.load().finally(() => { this.pending = null; });
    }
    await this.pending;
    return this.payload();
  }

  async load() {
    const now = Date.now();
    this.at = now; // a failed try also waits, so a down source is not hammered
    try {
      const q = '?mode=list&limit=50&ordering=net&net__lte=' + encodeURIComponent(new Date(now + DAYS * 86400000).toISOString());
      const j = await getJson(URL_BASE + q);
      this.data = shape(j && j.results, now, DAYS);
      this.error = null;
    } catch (e) {
      this.error = e.message;
      if (!this.data) this.data = []; // nothing to show yet; retry soon
    }
  }

  payload() { return { launches: this.data || [], updatedAt: new Date(this.at).toISOString(), error: this.error }; }
}

module.exports = { Launches, shape, endPoint, orbitKind };
