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
const mcp = require('./mcp');
const { UsageStore } = require('./usagestore');
const { HealthStore } = require('./healthstore');

const PORT = process.env.PORT || 3000;
const APP_PIN = process.env.APP_PIN || '';

const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/sw.js': ['sw.js', 'text/javascript; charset=utf-8'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json; charset=utf-8'],
  '/icon-192.png': ['icon-192.png', 'image/png'],
  '/icon-512.png': ['icon-512.png', 'image/png'],
  '/apple-touch-icon.png': ['apple-touch-icon.png', 'image/png'],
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
const poll = setInterval(async () => {
  if (!hs.configured) return;
  try { await hs.lights(true); pollWarned = false; }
  catch (e) { if (!pollWarned) { console.error('Background light check failed:', e && (e.code || e.message)); pollWarned = true; } }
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
  const a = crypto.createHash('sha256').update(String(given)).digest();
  const b = crypto.createHash('sha256').update(APP_PIN).digest();
  if (crypto.timingSafeEqual(a, b)) { fails.delete(ip); return 'ok'; }
  const n = ((f && f.n) || 0) + 1;
  fails.set(ip, { n: n, until: n >= 8 ? now + 10 * 60 * 1000 : 0 });
  return 'bad';
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readJson(req, max) {
  return new Promise((resolve) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > (max || 10000)) { req.destroy(); return resolve(null); }
      chunks.push(c);
    });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { resolve(null); } });
    req.on('error', () => resolve(null));
  });
}

function sendHubspaceError(res, e) {
  switch (e && e.code) {
    case 'OTP_REQUIRED':
      return sendJson(res, 409, { status: 'otp_required', hint: 'Hubspace emailed you a login code. Enter it here.' });
    case 'NOT_CONFIGURED':
      return sendJson(res, 503, { status: 'not_configured', error: 'Add HUBSPACE_USERNAME and HUBSPACE_PASSWORD in Railway Variables, then redeploy.' });
    case 'INVALID_AUTH':
      return sendJson(res, 502, { status: 'auth_failed', error: 'Hubspace rejected the login. Check HUBSPACE_USERNAME and HUBSPACE_PASSWORD in Railway.' });
    case 'NOT_FOUND':
      return sendJson(res, 404, { error: 'Light not found. Refresh and try again.' });
    case 'BAD_REQUEST':
      return sendJson(res, 400, { error: e.message });
    default:
      console.error('Hubspace error:', e && e.code, e && e.message);
      return sendJson(res, 502, { error: 'Could not reach Hubspace. Try again in a moment.' });
  }
}

async function handleApi(req, res, urlPath, query) {
  if (!APP_PIN) return sendJson(res, 503, { status: 'no_pin', error: 'Add APP_PIN in Railway Variables to turn on light control.' });
  const pin = checkPin(req);
  if (pin === 'locked') return sendJson(res, 429, { error: 'Too many wrong PINs. Wait 10 minutes.' });
  if (pin !== 'ok') return sendJson(res, 401, { error: 'Wrong PIN' });

  try {
    if (req.method === 'GET' && urlPath === '/api/lights') {
      const lights = await hs.lights(query.get('refresh') === '1');
      return sendJson(res, 200, { lights: lights });
    }

    const m = urlPath.match(/^\/api\/lights\/([^/]+)$/);
    if (req.method === 'POST' && m) {
      const body = await readJson(req);
      if (!body || typeof body !== 'object') return sendJson(res, 400, { error: 'Bad request' });
      const patch = {};
      if (typeof body.on === 'boolean') patch.on = body.on;
      if (typeof body.brightness === 'number') patch.brightness = body.brightness;
      if (typeof body.temperature === 'number' && body.temperature >= 1000 && body.temperature <= 10000) patch.temperature = body.temperature;
      const c = body.color;
      if (c && typeof c === 'object' && [c.r, c.g, c.b].every((v) => Number.isInteger(v) && v >= 0 && v <= 255)) {
        patch.color = { r: c.r, g: c.g, b: c.b };
      }
      const light = await hs.setLight(decodeURIComponent(m[1]), patch);
      return sendJson(res, 200, { light: light });
    }

    if (req.method === 'GET' && urlPath === '/api/server') {
      const snap = metrics.snapshot();
      const tok = hs.tokens;
      const state = hs.pending ? 'needs_code' : hs.lastAuthFail ? 'login_failed' : tok ? 'signed_in' : hs.configured ? 'ready' : 'not_set_up';
      return sendJson(res, 200, {
        tz: metrics.tz, uptimeSec: Math.round(process.uptime()), memoryMB: Math.round(process.memoryUsage().rss / 1048576),
        node: process.version, hubspace: state,
        latency: { rows: snap.rows, overall: snap.overall, samples: snap.samples, block: snap.block },
        requests: snap.requests, errors: snap.errors, lastCommand: snap.lastCommand, onSec: snap.onSec, elapsedSec: snap.elapsedSec,
        schedules: { active: Object.values(schedules.all()).filter((x) => x.enabled).length, next: schedules.next() },
        lights: (hs.cache ? hs._publicList() : []).map((l) => ({ id: l.id, name: l.name })),
        railway: railway.snapshot(),
      });
    }

    if (req.method === 'GET' && urlPath === '/api/health') {
      return sendJson(res, 200, { today: healthStore.today(), days: healthStore.list(14) });
    }
    if (req.method === 'POST' && urlPath === '/api/health') {
      const body = await readJson(req);
      if (!body || typeof body !== 'object') return sendJson(res, 400, { error: 'Bad request' });
      try { return sendJson(res, 200, { ok: true, day: healthStore.update(body) }); }
      catch (e) { return sendJson(res, 400, { error: e.message }); }
    }
    if (req.method === 'GET' && urlPath === '/api/usage') {
      return sendJson(res, 200, { usage: usageStore.get() });
    }
    if (req.method === 'POST' && urlPath === '/api/usage') {
      const body = await readJson(req);
      if (!body || typeof body !== 'object') return sendJson(res, 400, { error: 'Bad request' });
      try { return sendJson(res, 200, { usage: usageStore.update(body) }); }
      catch (e) { return sendJson(res, 400, { error: e.message }); }
    }
    if (req.method === 'GET' && urlPath === '/api/claude-log') {
      return sendJson(res, 200, { items: claudeLog.list(50), total: claudeLog.count() });
    }
    if (req.method === 'POST' && urlPath === '/api/claude-log') {
      const body = await readJson(req, 20000);
      if (!body || typeof body !== 'object') return sendJson(res, 400, { error: 'Bad request' });
      const item = claudeLog.add({ kind: body.kind, source: 'shortcut', title: body.title, question: body.question, answer: body.answer, summary: body.summary });
      return sendJson(res, 200, { ok: true, id: item.id });
    }
    const lm = urlPath.match(/^\/api\/claude-log\/([0-9a-f]+)\/delete$/);
    if (req.method === 'POST' && lm) {
      return sendJson(res, 200, { ok: claudeLog.remove(lm[1]) });
    }

    if (req.method === 'GET' && urlPath === '/api/schedules') {
      return sendJson(res, 200, { schedules: schedules.all(), tz: schedules.tz });
    }

    const sm = urlPath.match(/^\/api\/schedules\/([^/]+)$/);
    if (req.method === 'POST' && sm) {
      const body = await readJson(req);
      if (!body || typeof body !== 'object') return sendJson(res, 400, { error: 'Bad request' });
      const saved = schedules.set(decodeURIComponent(sm[1]), { enabled: body.enabled, from: body.from, to: body.to });
      return sendJson(res, 200, { schedule: saved });
    }

    if (req.method === 'POST' && urlPath === '/api/otp') {
      const body = await readJson(req);
      const code = body && typeof body.code === 'string' ? body.code.trim() : '';
      if (!/^[0-9A-Za-z]{4,12}$/.test(code)) return sendJson(res, 400, { error: 'Enter the code from the email.' });
      try {
        await hs.submitOtp(code);
        return sendJson(res, 200, { ok: true });
      } catch (e) {
        if (e.code === 'INVALID_OTP') return sendJson(res, 400, { error: e.message });
        throw e;
      }
    }

    return sendJson(res, 404, { error: 'Not found' });
  } catch (e) {
    return sendHubspaceError(res, e);
  }
}

async function handleMcp(req, res) {
  if (!APP_PIN) return sendJson(res, 503, { error: 'Add APP_PIN in Railway Variables first.' });
  const pin = checkPin(req);
  if (pin === 'locked') return sendJson(res, 429, { error: 'Too many wrong PINs. Wait 10 minutes.' });
  if (pin !== 'ok') return sendJson(res, 401, { error: 'Wrong PIN' });
  if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); return res.end(); }
  const body = await readJson(req, 50000);
  if (!body) return sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
  const deps = {
    log: claudeLog,
    usage: usageStore,
    health: healthStore,
    getLights: async () => (await hs.lights(false)),
    setLight: (id, patch) => hs.setLight(id, patch),
    snapshot: () => ({ claudeUsage: usageStore.get(), railway: railway.snapshot(), lightsOnSecToday: metrics.snapshot().onSec, uptimeSec: Math.round(process.uptime()), requestsToday: metrics.snapshot().requests, errorsToday: metrics.snapshot().errors }),
  };
  const one = async (m) => (m && typeof m === 'object' ? mcp.handle(m, deps) : { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } });
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map(one))).filter(Boolean);
    if (!out.length) { res.writeHead(202); return res.end(); }
    return sendJson(res, 200, out);
  }
  const out = await one(body);
  if (!out) { res.writeHead(202); return res.end(); }
  return sendJson(res, 200, out);
}

/* ---------- server ---------- */
const server = http.createServer((req, res) => {
  const parsed = new URL(req.url || '/', 'http://localhost');
  const urlPath = parsed.pathname;

  if (urlPath === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    return res.end('ok');
  }

  if (urlPath === '/mcp') {
    res.on('finish', () => metrics.request(res.statusCode));
    return handleMcp(req, res).catch((e) => { console.error('MCP error:', e && e.message); if (!res.headersSent) sendJson(res, 500, { error: 'Server error' }); });
  }

  if (urlPath.startsWith('/api/')) {
    if (urlPath !== '/api/server') res.on('finish', () => metrics.request(res.statusCode));
    return handleApi(req, res, urlPath, parsed.searchParams);
  }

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
});
