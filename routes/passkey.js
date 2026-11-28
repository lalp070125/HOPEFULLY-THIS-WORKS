'use strict';
/* Face ID (passkey) routes.
   Public (before the PIN check): POST /api/passkey/options, POST /api/passkey/login
   Needs the PIN or a Face ID session: GET /api/passkey, POST /api/passkey/register-options, /register, /remove */
const { sendJson, readJson } = require('./common');

function expected(req) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  const proto = String(req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http')).split(',')[0].trim();
  return { origin: proto + '://' + host, rpId: process.env.PASSKEY_RP_ID || host.replace(/:\d+$/, '') };
}

const hits = new Map(); // ip -> { n, reset }
function limited(ip) {
  const now = Date.now();
  let h = hits.get(ip);
  if (!h || h.reset < now) { h = { n: 0, reset: now + 10 * 60 * 1000 }; hits.set(ip, h); }
  h.n++;
  if (hits.size > 500) hits.clear();
  return h.n > 40;
}

module.exports = (ctx) => {
  const { passkeys } = ctx;

  const gated = async (req, res, urlPath) => {
    if (req.method === 'GET' && urlPath === '/api/passkey') {
      sendJson(res, 200, { count: passkeys.count(), creds: passkeys.list() });
      return true;
    }
    if (req.method === 'POST' && urlPath === '/api/passkey/register-options') {
      sendJson(res, 200, { challenge: passkeys.registerChallenge(), rpId: expected(req).rpId });
      return true;
    }
    if (req.method === 'POST' && urlPath === '/api/passkey/register') {
      const body = await readJson(req, 20000);
      if (!body) { sendJson(res, 400, { error: 'Could not read that.' }); return true; }
      try {
        const id = passkeys.register(body, expected(req), typeof body.name === 'string' ? body.name : 'iPhone');
        sendJson(res, 200, { ok: true, id });
      } catch (e) {
        if (e.code === 'BAD_REQUEST') sendJson(res, 400, { error: e.message });
        else { console.error('Passkey register error:', e && e.message); sendJson(res, 400, { error: 'Could not set up Face ID.' }); }
      }
      return true;
    }
    if (req.method === 'POST' && urlPath === '/api/passkey/remove') {
      const body = await readJson(req, 2000);
      if (!body || typeof body.id !== 'string') { sendJson(res, 400, { error: 'Missing id' }); return true; }
      sendJson(res, 200, { ok: true, removed: passkeys.remove(body.id) });
      return true;
    }
    return false;
  };

  /* No PIN needed here: a challenge reveals nothing, and a login needs a valid signature from the phone. */
  gated.pub = async (req, res, urlPath, ip) => {
    if (req.method !== 'POST') { sendJson(res, 405, { error: 'POST only' }); return; }
    if (limited(ip)) { sendJson(res, 429, { error: 'Too many tries. Wait a few minutes.' }); return; }
    if (urlPath === '/api/passkey/options') {
      sendJson(res, 200, { challenge: passkeys.loginChallenge(), ids: passkeys.ids() });
      return;
    }
    const body = await readJson(req, 20000);
    if (!body) { sendJson(res, 400, { error: 'Could not read that.' }); return; }
    try {
      sendJson(res, 200, passkeys.login(body, expected(req)));
    } catch (e) {
      if (e.code !== 'BAD_REQUEST') console.error('Passkey login error:', e && e.message);
      sendJson(res, 401, { error: e.code === 'BAD_REQUEST' ? e.message : 'Face ID check failed' });
    }
  };

  return gated;
};
