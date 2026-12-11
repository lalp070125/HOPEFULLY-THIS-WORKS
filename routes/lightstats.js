'use strict';
/*
 * Lights > Stats for one light: GET /api/lightstats?id=<light id>&days=30
 * Real: time on per day (history), time on per hour today (metrics), connection, Hubspace response time.
 * Estimates (the app labels them): energy = time on x share of rated power (brightness, white or color, logged
 * every minute by metrics.js) x the bulb's rated wattage, and bulb life used = hours on / a typical LED rated life.
 * Hubspace reports neither power nor bulb health.
 */
const { sendJson } = require('./common');
const { COLOR_SHARE } = require('../metrics');

// Rated wattage of known bulbs, from the maker's product listing. Hubspace often leaves the model empty
// (Luis's EcoSmart bulb reports only maker "Ecosmart" and "LED Light Bulb"), so a bulb can also be matched on
// its maker and what it can do. Unknown bulbs fall back to DEFAULT_WATTS, and the app lets you change it.
const KNOWN_BULBS = [
  { // EcoSmart 60 W-equivalent smart A19 color bulb, Hubspace (12A19060WRGBWH1 / 11A19060WRGBWH1): 8.5 W, 800 lm, 2200-6500 K
    model: /^1[12]A19060WRGBWH/i,
    match: (l) => /ecosmart/i.test(l.maker || '') && l.canColor && l.tempMin === 2200 && l.tempMax === 6500,
    watts: 8.5, name: 'EcoSmart A19 color bulb (60 W equivalent)', ratedHours: 25000,
  },
];
const DEFAULT_WATTS = 9;    // a typical 60 W-equivalent LED bulb
const RATED_HOURS = 25000;  // a typical LED rated life

function ratedWatts(light) {
  if (light) {
    const m = light.model ? String(light.model).trim() : '';
    const byModel = m && KNOWN_BULBS.find((b) => b.model && b.model.test(m));
    if (byModel) return { watts: byModel.watts, from: 'model', bulb: byModel.name, ratedHours: byModel.ratedHours };
    const byLook = KNOWN_BULBS.find((b) => b.match && b.match(light));
    if (byLook) return { watts: byLook.watts, from: 'match', bulb: byLook.name, ratedHours: byLook.ratedHours };
  }
  return { watts: DEFAULT_WATTS, from: 'default', bulb: null, ratedHours: RATED_HOURS };
}

function addDays(day, n) {
  const d = new Date(day + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

module.exports = (ctx) => async (req, res, urlPath, query) => {
  if (req.method !== 'GET' || urlPath !== '/api/lightstats') return false;
  const id = String((query && query.get('id')) || '').slice(0, 100);
  if (!id) { sendJson(res, 400, { error: 'Which light? Add ?id=' }); return true; }
  const n = Math.max(7, Math.min(90, parseInt(query.get('days'), 10) || 30));
  const { metrics, history, hs } = ctx;
  const snap = metrics.snapshot();
  const today = snap.day;
  const recs = {};
  for (const r of history.list(400)) recs[r.date] = r;
  const pick = (obj) => (obj && typeof obj === 'object' && typeof obj[id] === 'number' ? obj[id] : null);

  const days = [];
  for (let i = n - 1; i >= 0; i--) {
    const date = addDays(today, -i);
    if (date === today) { days.push({ date, onSec: snap.onSec[id] || 0, pw: pick(snap.pwPct) }); continue; }
    const r = recs[date];
    if (!r) { days.push({ date, onSec: null, pw: null }); continue; } // the server kept no record that day
    days.push({ date, onSec: pick(r.lightsOn) || 0, pw: pick(r.lightsPw) });
  }

  let totalOnSec = snap.onSec[id] || 0;
  let since = today;
  for (const date of Object.keys(recs).sort()) {
    if (date === today) continue;
    if (date < since) since = date;
    totalOnSec += pick(recs[date].lightsOn) || 0;
  }

  const list = hs.cache ? hs._publicList() : [];
  const light = list.find((l) => l.id === id) || null;
  const cmd = snap.lastCommand && snap.lastCommand.id === id ? snap.lastCommand.at : null;
  sendJson(res, 200, {
    id, tz: metrics.tz, today,
    days,
    hours: snap.onHr[id] || new Array(24).fill(0),
    hourSince: snap.hrSince == null ? Math.floor(snap.elapsedSec / 60) : snap.hrSince, // minutes after midnight
    nowMin: Math.floor(snap.elapsedSec / 60),
    todayOnSec: snap.onSec[id] || 0,
    totalOnSec: Math.round(totalOnSec), since,
    light: light ? { name: light.name, on: light.on, available: light.available, brightness: light.brightness, maker: light.maker || null, model: light.model || null, product: light.product || null } : null,
    hubspaceP95: snap.overall, lastCommand: cmd,
    assume: Object.assign(ratedWatts(light), { colorShare: COLOR_SHARE }),
  });
  return true;
};
