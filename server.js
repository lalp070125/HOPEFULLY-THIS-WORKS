// Zero-dependency server. Railway sets PORT.
// Flat layout: every file sits in the repo root, only the files below are served.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Hubspace } = require('./hubspace');
const { Schedules } = require('./schedules');
const { Metrics } = require('./metrics');
const { RailwayUsage } = require('./railway');
const { ClaudeLog } = require('./claudelog');
const { sendJson, sendHubspaceError } = require('./routes/common');
const { UsageStore } = require('./usagestore');
const { HealthStore } = require('./healthstore');
const { AgentStore } = require('./agentstore');
const { CarStore } = require('./carstore');
const { TaskStore } = require('./taskstore');
const { Routine } = require('./routine');
const { WebPush } = require('./webpush');
const { Alerts } = require('./alerts');
const { Backups } = require('./backups');
const { HistoryStore } = require('./history');
const { Weather } = require('./weather');
const { Passkeys } = require('./passkeys');

const PORT = process.env.PORT || 3000;
const APP_PIN = process.env.APP_PIN || '';
// Shift Board (/shift) has its own code, for the shift lead. It opens only /api/shift/*, never the rest of the app.
const SHIFT_PIN = process.env.SHIFT_PIN || '';

const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/app.css': ['app.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/worldmap.js': ['worldmap.js', 'text/javascript; charset=utf-8'],
  '/terminal-demo.js': ['terminal-demo.js', 'text/javascript; charset=utf-8'],
  '/terminal-demo.css': ['terminal-demo.css', 'text/css; charset=utf-8'],
  '/mascot.js': ['mascot.js', 'text/javascript; charset=utf-8'],
  '/mascot.css': ['mascot.css', 'text/css; charset=utf-8'],
  '/homeedit.js': ['homeedit.js', 'text/javascript; charset=utf-8'],
  '/homeedit.css': ['homeedit.css', 'text/css; charset=utf-8'],
  '/livefeed.js': ['livefeed.js', 'text/javascript; charset=utf-8'],
  '/livefeed.css': ['livefeed.css', 'text/css; charset=utf-8'],
  '/syspage.js': ['syspage.js', 'text/javascript; charset=utf-8'],
  '/syspage.css': ['syspage.css', 'text/css; charset=utf-8'],
  '/apple.css': ['apple.css', 'text/css; charset=utf-8'],
  '/sw.js': ['sw.js', 'text/javascript; charset=utf-8'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json; charset=utf-8'],
  '/icon-192.png': ['icon-192.png', 'image/png'],
  '/icon-512.png': ['icon-512.png', 'image/png'],
  '/apple-touch-icon.png': ['apple-touch-icon.png', 'image/png'],
  '/shift': ['shift.html', 'text/html; charset=utf-8'],
  '/shift/': ['shift.html', 'text/html; charset=utf-8'],
  '/shift.css': ['shift.css', 'text/css; charset=utf-8'],
  '/shift.js': ['shift.js', 'text/javascript; charset=utf-8'],
  '/shift.webmanifest': ['shift.webmanifest', 'application/manifest+json; charset=utf-8'],
  '/whatsnew.js': ['whatsnew.js', 'text/javascript; charset=utf-8'],
  '/shift-icon-192.png': ['shift-icon-192.png', 'image/png'],
  '/shift-icon-512.png': ['shift-icon-512.png', 'image/png'],
  '/shift-touch-icon.png': ['shift-touch-icon.png', 'image/png'],
  '/shift-study.html': ['shift-study.html', 'text/html; charset=utf-8'],
  // the test copy of Shift Board (Luis, Dec 28): its own page, script and look, and its own saved data (/api/shift-lab, shift-lab.json)
  '/shift-lab': ['shift-lab.html', 'text/html; charset=utf-8'],
  '/shift-lab/': ['shift-lab.html', 'text/html; charset=utf-8'],
  '/shift-lab.js': ['shift-lab.js', 'text/javascript; charset=utf-8'],
  '/shift-lab.css': ['shift-lab.css', 'text/css; charset=utf-8'], // Brewista 101 & Scoops Test, built into Shift Board's Study page
  '/fonts/anton.woff2': ['fonts/anton.woff2', 'font/woff2'],
  '/fonts/montserrat.woff2': ['fonts/montserrat.woff2', 'font/woff2'],
  '/fonts/montserrat-i800.woff2': ['fonts/montserrat-i800.woff2', 'font/woff2'],
};

/* ---------- Hubspace lights API (protected by APP_PIN) ---------- */
const hs = new Hubspace({
  username: process.env.HUBSPACE_USERNAME,
  password: process.env.HUBSPACE_PASSWORD,
  refreshToken: process.env.HUBSPACE_REFRESH_TOKEN,
  sessionFile: process.env.SESSION_FILE || path.join(__dirname, 'data', 'session.json'),
});

const sessionFile = process.env.SESSION_FILE || path.join(__dirname, 'data', 'session.json');
const schedules = new Schedules({
  file: process.env.SCHEDULE_FILE || path.join(path.dirname(sessionFile), 'schedules.json'),
  tz: process.env.SCHEDULE_TZ || 'America/Tijuana',
  run: (id, patch) => hs.setLight(id, patch),
});
schedules.start();
const { Routines } = require('./routines');
const routines = new Routines({
  file: path.join(path.dirname(sessionFile), 'routines.json'),
  tz: process.env.SCHEDULE_TZ || 'America/Tijuana',
  run: async (patch) => { // every light that is reachable, one after another
    const list = await hs.lights(true);
    for (const l of list) if (l.available) await hs.setLight(l.id, patch);
  },
});
routines.start();

const { Activity } = require('./activity');
const activity = new Activity();
const metrics = new Metrics({
  file: process.env.METRICS_FILE || path.join(path.dirname(sessionFile), 'metrics.json'),
  tz: process.env.SCHEDULE_TZ || 'America/Tijuana',
});
metrics.start();

const railway = new RailwayUsage({
  token: process.env.RAILWAY_API_TOKEN,
  workspaceId: process.env.RAILWAY_WORKSPACE_ID,
  file: path.join(path.dirname(sessionFile), 'railway.json'),
});
railway.start();

const healthStore = new HealthStore({ file: path.join(path.dirname(sessionFile), 'health.json'), tz: process.env.SCHEDULE_TZ || 'America/Tijuana' });
const usageStore = new UsageStore({ file: path.join(path.dirname(sessionFile), 'claude-usage.json') });
const claudeLog = new ClaudeLog({ file: path.join(path.dirname(sessionFile), 'claude-log.json') });

const agents = new AgentStore({ file: path.join(path.dirname(sessionFile), 'agents.json') });
const cars = new CarStore({ file: path.join(path.dirname(sessionFile), 'cars.json') });
const routine = new Routine();
const tasks = new TaskStore({ file: path.join(path.dirname(sessionFile), 'tasks.json') });
cars.start();
const rawRate = cars.refreshRate.bind(cars);
cars.refreshRate = async (force) => { // log it only when a new rate really came in
  const before = cars.rate.at;
  const r = await rawRate(force);
  if (cars.rate.at !== before) activity.log('bg', 'exchange rate: 1 USD = ' + Number(cars.rate.mxnPerUsd).toFixed(2) + ' MXN');
  return r;
};
const passkeys = new Passkeys({ file: path.join(path.dirname(sessionFile), 'passkeys.json') });

const { ShiftStore } = require('./shiftstore');
const shift = new ShiftStore({ file: path.join(path.dirname(sessionFile), 'shift.json') });
const { RequestStore } = require('./shiftrequests');
const shiftRequests = new RequestStore({ file: path.join(path.dirname(sessionFile), 'shift-requests.json') }); // the lead's fix requests and questions for Luis
const { OpenLog } = require('./shiftopens');
const { Briturn } = require('./briturn');
const briturn = new Briturn({ file: path.join(path.dirname(sessionFile), 'briturn.json') }); // her Briturn plug's login (Off button on Shift Board)
const shiftOpens = new OpenLog({ file: path.join(path.dirname(sessionFile), 'shift-opens.json') }); // when the lead's code opened Shift Board (Developer page only)
/* The test copy's data (Luis, Dec 28: "nothing bad is supposed to happen to the current dashboard"): its own files, its own safety
   copies and undo list, and no fallback to the live board's backups. It starts as a copy of the live data once, then never reads or
   writes the live files again. No plug: its Off button does nothing. */
const dataDir = path.dirname(sessionFile);
const shiftLab = new ShiftStore({ file: path.join(dataDir, 'shift-lab.json'), histFile: path.join(dataDir, 'shift-lab-history.json'), backupDir: path.join(dataDir, 'shift-lab-backups'), appBackupDir: path.join(dataDir, 'shift-lab-no-app-backups') });
if (!shiftLab.doc && shift.doc) { const r = shiftLab.put(JSON.parse(JSON.stringify(shift.doc)), 0); if (!r.ok) console.error('Shift Board test copy: could not copy the live data:', r.error); }
const shiftLabRequests = new RequestStore({ file: path.join(dataDir, 'shift-lab-requests.json') });
const shiftLabOpens = new OpenLog({ file: path.join(dataDir, 'shift-lab-opens.json') });

const backups = new Backups({
  dataDir: path.dirname(sessionFile),
  tz: process.env.SCHEDULE_TZ || 'America/Tijuana',
  reload: {
    'schedules.json': () => schedules.reload(),
    'routines.json': () => routines.reload(),
    'claude-log.json': () => claudeLog.reload(),
    'claude-usage.json': () => usageStore.reload(),
    'health.json': () => healthStore.reload(),
    'cars.json': () => cars.reload(), 'tasks.json': () => tasks.reload(),
    'history.json': () => history.reload(),
    'shift.json': () => shift.reload(), 'shift-history.json': () => shift.reload(), 'shift-requests.json': () => shiftRequests.reload(), 'shift-opens.json': () => shiftOpens.reload(),
    'shift-lab.json': () => shiftLab.reload(), 'shift-lab-history.json': () => shiftLab.reload(), 'shift-lab-requests.json': () => shiftLabRequests.reload(), 'shift-lab-opens.json': () => shiftLabOpens.reload(),
  },
});
const rawSnap = backups.snapshot.bind(backups);
backups.snapshot = () => { const r = rawSnap(); activity.log(r ? 'bg' : 'error', r ? 'backup saved \u00b7 ' + r.date : 'backup failed'); return r; };
backups.start();

// Weather defaults to Mexicali. Change with WEATHER_LAT, WEATHER_LON, WEATHER_NAME, AVIATION_STATIONS and AVIATION_BACKUP (comma-separated ICAO codes).
const weather = new Weather({
  lat: Number(process.env.WEATHER_LAT) || 32.6245,
  lon: Number(process.env.WEATHER_LON) || -115.4523,
  name: process.env.WEATHER_NAME || 'Mexicali',
  tz: process.env.SCHEDULE_TZ || 'America/Tijuana',
  stations: (process.env.AVIATION_STATIONS || 'MMML,KCXL,KIPL,KNYL,KSAN').split(',').map((x) => x.trim().toUpperCase()).filter((x) => /^[A-Z0-9]{3,4}$/.test(x)).slice(0, 8),
  backups: (process.env.AVIATION_BACKUP || 'KNJK,KYUM,MMTJ,KTRM,MMPE').split(',').map((x) => x.trim().toUpperCase()).filter((x) => /^[A-Z0-9]{3,4}$/.test(x)).slice(0, 8),
});

// Time the calls that actually go out to Hubspace
const rawLights = hs.lights.bind(hs);
hs.lights = async (force) => {
  const before = hs.cache && hs.cache.at;
  const t = Date.now();
  let list;
  try { list = await rawLights(force); return list; }
  finally {
    if (!hs.cache || hs.cache.at !== before) { // cache hits are not network calls
      metrics.latency('list-lights', Date.now() - t);
      if (list) metrics.track(list);
    }
  }
};

// Check the lights once a minute so "hours on today" is counted even when the app is closed
let pollWarned = false;
const live = { hubspaceDownSince: null }; // when the background light check started failing (the alerts use this)
const poll = setInterval(async () => {
  if (!hs.configured) return;
  try { await hs.lights(true); pollWarned = false; if (live.hubspaceDownSince) activity.log('bg', 'hubspace is back'); live.hubspaceDownSince = null; }
  catch (e) { if (!live.hubspaceDownSince) { live.hubspaceDownSince = Date.now(); activity.log('error', 'hubspace check failing: ' + ((e && (e.code || e.message)) || 'unknown')); } if (!pollWarned) { console.error('Background light check failed:', e && (e.code || e.message)); pollWarned = true; } }
}, 60000);
if (poll.unref) poll.unref();
const rawSet = hs.setLight.bind(hs);
hs.setLight = async (id, patch) => {
  const t = Date.now();
  try { const r = await rawSet(id, patch); metrics.command(id); return r; }
  finally { metrics.latency('set-light', Date.now() - t); }
};
for (const fn of ['_refresh', 'login']) {
  const raw = hs[fn].bind(hs);
  hs[fn] = async (...args) => { const t = Date.now(); try { return await raw(...args); } finally { metrics.latency('sign-in', Date.now() - t); } };
}

const fails = new Map(); // ip -> { n, until }
let failTotal = 0;
const security = {
  failTotal: () => failTotal,
  lockedNow: () => { const now = Date.now(); let n = 0; fails.forEach((f) => { if (f.until > now) n++; }); return n; },
};
function clientIp(req) {
  return String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || 'unknown';
}
function checkPin(req) {
  const ip = clientIp(req);
  const now = Date.now();
  let f = fails.get(ip);
  if (f && f.until && f.until <= now) { fails.delete(ip); f = null; }
  if (f && f.until > now) return 'locked';
  const given = req.headers['x-pin'] || String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (passkeys.sessionValid(given)) return 'ok'; // a Face ID session
  const a = crypto.createHash('sha256').update(String(given)).digest();
  const b = crypto.createHash('sha256').update(APP_PIN).digest();
  if (crypto.timingSafeEqual(a, b)) { fails.delete(ip); return 'ok'; }
  failTotal++;
  const n = ((f && f.n) || 0) + 1;
  fails.set(ip, { n: n, until: n >= 8 ? now + 10 * 60 * 1000 : 0 });
  return 'bad';
}

/* Everything the route modules need, in one place. */
const push = new WebPush({
  file: path.join(path.dirname(sessionFile), 'push.json'),
  subject: process.env.VAPID_SUBJECT || (process.env.RAILWAY_PUBLIC_DOMAIN ? 'https://' + process.env.RAILWAY_PUBLIC_DOMAIN : 'mailto:owner@localhost'),
});
const historyTz = process.env.SCHEDULE_TZ || 'America/Tijuana';
const history = new HistoryStore({ file: path.join(path.dirname(sessionFile), 'history.json'), tz: historyTz });
history.start(() => {
  const m = metrics.snapshot();
  const onSec = m.onSec || {};
  const rw = railway.snapshot();
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: historyTz });
  const today = history.today();
  const doneToday = tasks.tasks.filter((t) => t.status === 'done' && t.doneAt && day.format(new Date(t.doneAt)) === today).length;
  const cs = cars.summary();
  return {
    lightsOnSec: Object.keys(onSec).reduce((a, k) => a + onSec[k], 0),
    lightsOn: onSec,
    lightsPw: m.pwPct,
    requests: m.requests, errors: m.errors, latencyP95: m.overall,
    memoryMB: process.memoryUsage().rss / 1048576,
    railwayUsed: rw.source === 'railway' ? rw.used : null,
    railwayPeriodStart: rw.source === 'railway' ? rw.periodStart : null,
    railwayEstimate: rw.source === 'estimate' ? rw.used : null,
    tasksOpen: tasks.openCount(), tasksDone: doneToday,
    carsActive: cs.active, carsSold: cs.counts.sold, carsTiedUsd: cs.tiedUsd, carsRealizedUsd: cs.realizedUsd,
  };
});
/* Sky (planes, launches, ISS) and light modes (launch glow, ISS alert, weather and music colors) */
const { Planes, Launches, Iss } = require('./sky');
const { Spotify } = require('./spotify');
const { LightFx } = require('./lightfx');
const home = { lat: Number(process.env.WEATHER_LAT) || 32.6245, lon: Number(process.env.WEATHER_LON) || -115.4523 };
const planes = new Planes({ lat: home.lat, lon: home.lon, radiusNm: Number(process.env.PLANES_RADIUS_NM) || 30 });
const launches = new Launches();
const iss = new Iss({ lat: home.lat, lon: home.lon, elevM: 4 });
const spotify = new Spotify({
  file: path.join(path.dirname(sessionFile), 'spotify.json'),
  clientId: process.env.SPOTIFY_CLIENT_ID, clientSecret: process.env.SPOTIFY_CLIENT_SECRET,
  redirectUri: process.env.SPOTIFY_REDIRECT_URI || (process.env.RAILWAY_PUBLIC_DOMAIN ? 'https://' + process.env.RAILWAY_PUBLIC_DOMAIN + '/spotify/callback' : 'http://localhost:' + PORT + '/spotify/callback'),
  log: (m) => activity.log('bg', m),
});
const fx = new LightFx({
  file: path.join(path.dirname(sessionFile), 'fx.json'), hs, tz: process.env.SCHEDULE_TZ || 'America/Tijuana',
  weather, launches, iss, spotify, log: (m) => activity.log('bg', m),
});
fx.start();
backups.reload['fx.json'] = () => fx.reload();

const { Releases } = require('./releases');
const releases = new Releases({ dataDir: path.dirname(sessionFile), version: require('./sw-version')() }); // "You're on the new version"

const ctx = { shift, shiftRequests, shiftOpens, briturn, planes, launches, iss, spotify, fx, push, hs, live, activity, metrics, schedules, routines, railway, history, claudeLog, usageStore, healthStore, agents, cars, tasks, routine, backups, weather, security, passkeys, sessionFile, version: 'v' + (require('./sw-version')()) };

/* Add a feature: write routes/<name>.js (see routes/health.js) and list it here. */
const routeModules = ['lights', 'lightstats', 'stats', 'claude', 'health', 'settings', 'weather', 'agents', 'cars', 'tasks', 'activity', 'sky', 'push', 'requests', 'passkey'].map((n) => require('./routes/' + n)(ctx));
const passkeyRoute = routeModules[routeModules.length - 1];
const mcpRoute = require('./routes/mcp')(ctx);
const shiftRoute = require('./routes/shift')(ctx);
const shiftLabRoute = require('./routes/shift')(Object.assign({}, ctx, { shift: shiftLab, shiftRequests: shiftLabRequests, shiftOpens: shiftLabOpens, briturn: null, lab: true }));

/* Shift Board's own gate: SHIFT_PIN (the shift lead), or Luis's APP_PIN or Face ID session (handed over by the HOME app's Shift Board bar).
   Sets req.shiftRole ('owner' or 'lead'); routes/shift.js keeps the Developer page to the owner.
   Wrong codes count toward the same lockout as the app PIN. */
function sameText(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}
function shiftGate(req, res) {
  const ip = clientIp(req), now = Date.now();
  let f = fails.get(ip);
  if (f && f.until && f.until <= now) { fails.delete(ip); f = null; }
  if (f && f.until > now) { sendJson(res, 429, { error: 'Too many wrong codes. Wait 10 minutes.' }); return false; }
  const given = String(req.headers['x-shift-code'] || '');
  const shiftReady = SHIFT_PIN && SHIFT_PIN !== APP_PIN; // the same code as the app PIN would open everything, so it is refused
  // owner = Luis (his app PIN or Face ID session): also opens the Developer page. lead = the shift lead's own code.
  const role = !given ? null : (APP_PIN && sameText(given, APP_PIN)) || passkeys.sessionValid(given) ? 'owner' : shiftReady && sameText(given, SHIFT_PIN) ? 'lead' : null;
  if (role) { fails.delete(ip); req.shiftRole = role; return true; }
  if (given) { // a wrong code counts toward the lockout, so this cannot be used to guess the app PIN either
    failTotal++;
    const n = ((f && f.n) || 0) + 1;
    fails.set(ip, { n: n, until: n >= 8 ? now + 10 * 60 * 1000 : 0 });
  }
  if (!shiftReady) sendJson(res, 503, { status: 'no_code', error: 'Shift Board is not set up yet. Luis needs to add SHIFT_PIN in Railway.' });
  else sendJson(res, 401, { error: 'Wrong code' });
  return false;
}

function gate(req, res) {
  if (!APP_PIN) { sendJson(res, 503, { status: 'no_pin', error: 'Add APP_PIN in Railway Variables to turn on light control.' }); return false; }
  const pin = checkPin(req);
  if (pin === 'locked') { sendJson(res, 429, { error: 'Too many wrong PINs. Wait 10 minutes.' }); return false; }
  if (pin !== 'ok') { sendJson(res, 401, { error: 'Wrong PIN' }); return false; }
  return true;
}

async function handleApi(req, res, urlPath, query) {
  if (urlPath === '/api/passkey/options' || urlPath === '/api/passkey/login') {
    try { return await passkeyRoute.pub(req, res, urlPath, clientIp(req)); } catch (e) { console.error('Passkey error:', e && e.message); return sendJson(res, 500, { error: 'Server error' }); }
  }
  if (urlPath.startsWith('/api/shift-lab/')) { // the test copy: the same code and the same routes, on its own data
    if (!shiftGate(req, res)) return;
    try { if (await shiftLabRoute(req, res, '/api/shift/' + urlPath.slice('/api/shift-lab/'.length))) return; return sendJson(res, 404, { error: 'Not found' }); }
    catch (e) { console.error('Shift Board test copy error:', e && e.message); return sendJson(res, 500, { error: 'Server error' }); }
  }
  if (urlPath.startsWith('/api/shift/')) {
    if (!shiftGate(req, res)) return;
    try { if (await shiftRoute(req, res, urlPath)) return; return sendJson(res, 404, { error: 'Not found' }); }
    catch (e) { console.error('Shift Board error:', e && e.message); return sendJson(res, 500, { error: 'Server error' }); }
  }
  if (!gate(req, res)) return;
  try {
    for (const route of routeModules) {
      if (await route(req, res, urlPath, query)) return;
    }
    return sendJson(res, 404, { error: 'Not found' });
  } catch (e) {
    return sendHubspaceError(res, e);
  }
}

async function handleMcp(req, res) {
  if (!gate(req, res)) return;
  return mcpRoute(req, res);
}

/* ---------- server ---------- */
const server = http.createServer((req, res) => {
  const parsed = new URL(req.url || '/', 'http://localhost');
  const urlPath = parsed.pathname;

  if (urlPath === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    return res.end('ok');
  }

  if (urlPath === '/spotify/callback' && req.method === 'GET') { // Spotify sends the browser back here after sign-in
    return spotify.callback(parsed.searchParams).then((r) => {
      const msg = r.ok ? 'Spotify is connected' + (r.user ? ' as ' + r.user : '') + '. Music mode can follow your songs now.' : r.error;
      const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
      res.writeHead(r.ok ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'", 'Referrer-Policy': 'no-referrer' });
      res.end('<!DOCTYPE html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Spotify</title>' +
        '<body style="margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0b0712;color:#fff;font:17px -apple-system,system-ui,sans-serif;text-align:center">' +
        '<div style="padding:24px;max-width:340px"><div style="font-size:44px;margin-bottom:12px">' + (r.ok ? '\u2705' : '\u26a0\ufe0f') + '</div><p>' + esc(msg) + '</p>' +
        '<p style="color:rgba(255,255,255,0.6);font-size:15px">' + (r.ok ? 'You can close this page and go back to the HOME app.' : 'Close this page and try Connect again in the HOME app.') + '</p></div>');
    }).catch(() => { res.writeHead(500, { 'Content-Type': 'text/plain' }); res.end('Spotify sign-in failed. Try again.'); });
  }

  if (urlPath === '/mcp') {
    res.on('finish', () => metrics.request(res.statusCode));
    return handleMcp(req, res).catch((e) => { console.error('MCP error:', e && e.message); if (!res.headersSent) sendJson(res, 500, { error: 'Server error' }); });
  }

  if (urlPath.startsWith('/api/')) {
    if (urlPath !== '/api/server' && !urlPath.startsWith('/api/activity')) res.on('finish', () => metrics.request(res.statusCode));
    if (req.method !== 'GET' && req.method !== 'HEAD' && !urlPath.startsWith('/api/passkey') && !urlPath.startsWith('/api/shift/') && !urlPath.startsWith('/api/shift-lab/')) res.on('finish', () => activity.log('app', req.method + ' ' + urlPath + ' \u2192 ' + res.statusCode));
    return handleApi(req, res, urlPath, parsed.searchParams);
  }

  if (urlPath === '/whatsnew.json') return sendJson(res, 200, releases.info());

  const entry = FILES[urlPath];
  if (!entry) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    return res.end('Not found');
  }

  fs.readFile(path.join(__dirname, entry[0]), (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('Not found');
    }
    res.writeHead(200, {
      'Content-Type': entry[1],
      'Cache-Control': 'no-cache', // a redeploy shows up on the next open
    });
    res.end(data);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Dashboard running on port ${PORT}`);
  activity.log('boot', 'server started \u00b7 ' + ctx.version);
  new Alerts(ctx, push).start();
});
