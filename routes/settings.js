'use strict';
/* Settings sheet: status of connections and backups, plus backup download and restore. */
const { sendJson, readJson } = require('./common');

module.exports = (ctx) => async (req, res, urlPath) => {
  const { hs, backups, security, railway } = ctx;

  if (req.method === 'GET' && urlPath === '/api/settings') {
    const tok = hs.tokens;
    const hubspace = hs.pending ? 'needs_code' : hs.lastAuthFail ? 'login_failed' : tok ? 'signed_in' : hs.configured ? 'ready' : 'not_set_up';
    sendJson(res, 200, {
      backups: backups.status(),
      hubspace,
      railwayToken: railway.snapshot().hasToken,
      faceId: ctx.passkeys.count(),
      security: { lockedNow: security.lockedNow(), wrongPinsSinceStart: security.failTotal() },
      node: process.version,
      tz: backups.tz,
      version: ctx.version,
    });
    return true;
  }

  if (req.method === 'POST' && urlPath === '/api/backup/now') {
    const r = backups.snapshot();
    if (!r) { sendJson(res, 500, { error: 'Backup failed: ' + (backups.status().error || 'unknown error') }); return true; }
    sendJson(res, 200, { ok: true, backups: backups.status() });
    return true;
  }

  if (req.method === 'GET' && urlPath === '/api/backup/download') {
    sendJson(res, 200, backups.bundle());
    return true;
  }

  if (req.method === 'POST' && urlPath === '/api/backup/restore') {
    const body = await readJson(req, 2 * 1024 * 1024);
    if (!body) { sendJson(res, 400, { error: 'Could not read that file.' }); return true; }
    try {
      const names = backups.restore(body);
      sendJson(res, 200, { ok: true, restored: names });
    } catch (e) {
      if (e.code === 'BAD_REQUEST') sendJson(res, 400, { error: e.message });
      else throw e;
    }
    return true;
  }

  return false;
};
