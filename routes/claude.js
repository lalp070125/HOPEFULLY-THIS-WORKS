'use strict';
/* Claude usage numbers and the Claude log (Shortcut and connector entries). */
const { sendJson, readJson } = require('./common');

module.exports = (ctx) => async (req, res, urlPath) => {
  const { usageStore, claudeLog } = ctx;

  if (req.method === 'GET' && urlPath === '/api/usage') {
    sendJson(res, 200, { usage: usageStore.get() });
    return true;
  }
  if (req.method === 'POST' && urlPath === '/api/usage') {
    const body = await readJson(req);
    if (!body || typeof body !== 'object') { sendJson(res, 400, { error: 'Bad request' }); return true; }
    try { sendJson(res, 200, { usage: usageStore.update(body) }); }
    catch (e) { sendJson(res, 400, { error: e.message }); }
    return true;
  }

  if (req.method === 'GET' && urlPath === '/api/claude-log') {
    sendJson(res, 200, { items: claudeLog.list(50), total: claudeLog.count() });
    return true;
  }
  if (req.method === 'POST' && urlPath === '/api/claude-log') {
    const body = await readJson(req, 20000);
    if (!body || typeof body !== 'object') { sendJson(res, 400, { error: 'Bad request' }); return true; }
    const item = claudeLog.add({ kind: body.kind, source: 'shortcut', title: body.title, question: body.question, answer: body.answer, summary: body.summary });
    sendJson(res, 200, { ok: true, id: item.id });
    return true;
  }
  const lm = urlPath.match(/^\/api\/claude-log\/([0-9a-f]+)\/delete$/);
  if (req.method === 'POST' && lm) {
    sendJson(res, 200, { ok: claudeLog.remove(lm[1]) });
    return true;
  }
  return false;
};
