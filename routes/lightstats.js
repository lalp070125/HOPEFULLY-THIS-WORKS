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

// Rated wattage by product model (from the maker's spec sheet), matched on the model Hubspace reports.
// Add a model here when a new bulb shows up; unknown models fall back to DEFAULT_WATTS and the app lets you change it.
const WATTS_BY_MODEL = {
};
const DEFAULT_WATTS = 9;    // a typical 60 W-equivalent LED bulb
const RATED_HOURS = 25000;  // a typical LED rated life

function ratedWatts(light) {
  const m = light && light.model ? String(light.model).trim().toUpperCase() : '';
  if (m && WATTS_BY_MODEL[m]) return { watts: WATTS_BY_MODEL[m], from: 'model' };
  return { watts: DEFAULT_WATTS, from: 'default' };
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
    assume: Object.assign(ratedWatts(light), { ratedHours: RATED_HOURS, colorShare: COLOR_SHARE }),
  });
  return true;
};
