'use strict';
/* Apple Watch / Apple Health numbers pushed from an iPhone Shortcut. */
const { sendJson, readJson } = require('./common');

module.exports = (ctx) => async (req, res, urlPath) => {
  const { healthStore } = ctx;
  if (req.method === 'GET' && urlPath === '/api/health') {
    sendJson(res, 200, { today: healthStore.today(), days: healthStore.list(14) });
    return true;
  }
  if (req.method === 'POST' && urlPath === '/api/health') {
    const body = await readJson(req);
    if (!body || typeof body !== 'object') { sendJson(res, 400, { error: 'Bad request' }); return true; }
    try { sendJson(res, 200, { ok: true, day: healthStore.update(body) }); }
    catch (e) { sendJson(res, 400, { error: e.message }); }
    return true;
  }
  return false;
};
