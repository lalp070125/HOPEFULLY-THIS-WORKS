'use strict';
/* GET /api/tasks lists them (and says whether Claude is connected). POST /api/tasks {text} adds one and sends it to Claude;
   POST {id, send:true} sends it again; POST {id, status, note} changes one.
   DELETE /api/tasks?id= removes one; DELETE /api/tasks?done=1 clears the finished ones. */
const { sendJson, readJson } = require('./common');
const { taskPrompt } = require('../routine');

module.exports = (ctx) => async (req, res, urlPath, query) => {
  if (urlPath !== '/api/tasks') return false;
  const { tasks, routine, activity } = ctx;

  async function send(t) {
    if (!routine.configured()) return t;
    const done = activity.begin('sending task to Claude');
    try {
      const r = await routine.fire(taskPrompt(t));
      activity.log('app', 'task sent to Claude · ' + t.text.slice(0, 40));
      return tasks.setSent(t.id, { url: r.url });
    } catch (e) {
      activity.log('error', 'task not sent · ' + e.message);
      return tasks.setSent(t.id, { error: e.message });
    } finally { done(); }
  }

  if (req.method === 'GET') { sendJson(res, 200, { tasks: tasks.list(), connected: routine.configured(), now: Date.now() }); return true; }
  if (req.method === 'POST') {
    const body = await readJson(req);
    if (!body || typeof body !== 'object') { sendJson(res, 400, { error: 'Bad request' }); return true; }
    try {
      if (body.id && body.send) {
        const t = tasks.get(String(body.id));
        if (!t) { sendJson(res, 404, { error: 'No such task' }); return true; }
        if (!routine.configured()) { sendJson(res, 409, { error: 'Claude is not connected yet.' }); return true; }
        sendJson(res, 200, { ok: true, task: await send(t) });
      } else if (body.id) sendJson(res, 200, { ok: true, task: tasks.update(body.id, { status: body.status, note: body.note }) });
      else sendJson(res, 200, { ok: true, task: await send(tasks.add(body.text, 'phone')) });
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
