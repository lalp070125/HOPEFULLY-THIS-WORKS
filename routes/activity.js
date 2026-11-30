'use strict';
/* GET /api/activity?boot=<id>&after=<seq>: what the server has been doing (for the Home terminal and the boot screen). */
const { sendJson } = require('./common');

module.exports = (ctx) => async (req, res, urlPath, query) => {
  if (urlPath !== '/api/activity') return false;
  if (req.method !== 'GET') { sendJson(res, 405, { error: 'Method not allowed' }); return true; }
  const snap = ctx.activity.snapshot(String(query.get('boot') || ''), Number(query.get('after')));
  snap.version = ctx.version;
  sendJson(res, 200, snap);
  return true;
};
