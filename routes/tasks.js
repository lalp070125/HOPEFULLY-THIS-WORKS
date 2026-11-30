'use strict';
/* GET /api/tasks lists them. POST /api/tasks {text} adds one; POST {id, status, note} changes one.
   DELETE /api/tasks?id= removes one; DELETE /api/tasks?done=1 clears the finished ones. */
const { sendJson, readJson } = require('./common');

module.exports = (ctx) => async (req, res, urlPath, query) => {
  if (urlPath !== '/api/tasks') return false;
  const { tasks } = ctx;
  if (req.method === 'GET') { sendJson(res, 200, { tasks: tasks.list(), now: Date.now() }); return true; }
  if (req.method === 'POST') {
    const body = await readJson(req);
    if (!body || typeof body !== 'object') { sendJson(res, 400, { error: 'Bad request' }); return true; }
    try {
      if (body.id) sendJson(res, 200, { ok: true, task: tasks.update(body.id, { status: body.status, note: body.note }) });
      else sendJson(res, 200, { ok: true, task: tasks.add(body.text, 'phone') });
    } catch (e) { sendJson(res, 400, { error: e.message }); }
    return true;
  }
  if (req.method === 'DELETE') {
    if (query.get('done')) { sendJson(res, 200, { ok: true, cleared: tasks.clearDone() }); return true; }
    sendJson(res, 200, { ok: tasks.remove(String(query.get('id') || '')) });
    return true;
  }
  return false;
};
