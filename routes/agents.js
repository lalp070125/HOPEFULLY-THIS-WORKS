'use strict';
/* GET /api/agents lists them; POST /api/agents {name, task, status, note} reports one; DELETE /api/agents?name= removes one. */
const { sendJson, readJson } = require('./common');

module.exports = (ctx) => async (req, res, urlPath, query) => {
  if (urlPath !== '/api/agents') return false;
  const { agents } = ctx;
  if (req.method === 'GET') { sendJson(res, 200, { agents: agents.list(), now: Date.now() }); return true; }
  if (req.method === 'POST') {
    const body = await readJson(req);
    if (!body || typeof body !== 'object') { sendJson(res, 400, { error: 'Bad request' }); return true; }
    try { sendJson(res, 200, { ok: true, agent: agents.report(body) }); } catch (e) { sendJson(res, 400, { error: e.message }); }
    return true;
  }
  if (req.method === 'DELETE') { sendJson(res, 200, { ok: agents.remove(query.get('name')) }); return true; }
  return false;
};
